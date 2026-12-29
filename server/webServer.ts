import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, realpathSync } from "node:fs";
import { get } from "node:http";
import { type AddressInfo, connect, createServer, type Server } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";
import { removeFolder } from "./files.ts";
import { enclose, type View } from "./ownSandbox.ts";
import { OFFLINE_CACHES, searchPath, secretVariables } from "./sandbox.ts";

/** How long a server has until it answers */
const START_LIMIT_MS = 90_000;
const ASK_AGAIN_MS = 100;
/** How long an address of this computer has to answer */
const ADDRESS_LIMIT_MS = 1000;
/** How long to wait for the last of its processes. One that has gone its own way can hold this up for good */
const END_LIMIT_MS = 5000;
/** Characters of what the server says, for the model at once and for the user */
const LOG_LENGTH = 3000;
const WHOLE_LOG_LENGTH = 20_000;

const WINDOWS = process.platform === "win32";

/**
 * Runs beside the server on Linux, where the sandbox has a network of its own, and lets the app in
 * through a file.
 */
const DOOR = `
const { connect, createServer } = require("node:net");
const [path, port] = process.argv.slice(1);
createServer((from) => {
  const to = connect(Number(port), "localhost");
  from.pipe(to).pipe(from);
  from.on("error", () => to.destroy());
  to.on("error", () => from.destroy());
}).listen(path);
`;

type Options = {
  /** The copy that the command runs in, the only folder that it can write to */
  directory: string;
  view: View;
  /** Whether it runs in the sandbox. Only the user can allow anything else */
  sandboxed: boolean;
  signal: AbortSignal;
};

/** The server of a web app, which only this computer reaches */
export class WebServer {
  readonly address: string;
  readonly #ports: number[];
  readonly #child: ChildProcess;
  readonly #temporary: string;
  /** Leads to the file in `DOOR` */
  readonly #bridge: Server | undefined;
  #log = "";
  #wholeLog = "";
  #problem: string | undefined;

  private constructor(ports: [number, number], child: ChildProcess, temporary: string, bridge?: Server) {
    this.address = `http://localhost:${ports[0]}`;
    this.#ports = ports;
    this.#child = child;
    this.#temporary = temporary;
    this.#bridge = bridge;
    const note = (text: Buffer) => {
      this.#log = (this.#log + text.toString()).slice(-LOG_LENGTH);
      this.#wholeLog = (this.#wholeLog + text.toString()).slice(-WHOLE_LOG_LENGTH);
    };
    child.stdout!.on("data", note);
    child.stderr!.on("data", note);
    child.on("error", ({ message }) => (this.#problem = `It couldn't start: ${message}`));
    child.on("exit", (code, signal) => (this.#problem ??= `It has ended with ${signal ?? `exit code ${code}`}`));
  }

  /** Whether this computer has a sandbox for servers */
  static async hasSandbox(): Promise<boolean> {
    const command = enclose(["/bin/sh", "-c", ":"], { hidden: [], open: [], writable: [], ports: [] });
    if (!command) return false;
    const child = spawn(command[0]!, command.slice(1), { stdio: "ignore" });
    return once(child, "exit").then(([code]) => code === 0, () => false);
  }

  /**
   * Starts a server and waits until it answers. In the command, $PORT stands for the port that it has to
   * listen on, and $API_PORT for that of a second server, if it needs one. Throws what went wrong.
   */
  static async start(command: string, { directory, view, sandboxed, signal }: Options): Promise<WebServer> {
    const temporary = realpathSync(mkdtempSync(join(tmpdir(), "tsukibito-server-")));
    const door = join(temporary, "door");
    const isApart = sandboxed && process.platform === "linux";
    const holder = createServer();
    const apiPort = await listen(holder);
    const bridge = isApart ? bridgeTo(door) : createServer();
    const port = await listen(bridge);
    // The server listens on these itself, unless it has a network of its own.
    await Promise.all([holder, ...(isApart ? [] : [bridge])].map((one) => once(one.close(), "close")));

    const text = command.replaceAll("$PORT", String(port)).replaceAll("$API_PORT", String(apiPort));
    const withDoor = `ELECTRON_RUN_AS_NODE=1 "$0" -e "$1" "$2" ${port} & exec /bin/sh -c "$3"`;
    const inside = isApart ? [withDoor, process.execPath, DOOR, door, text] : [text];
    const writable = [temporary, directory];
    const open = [...view.open, ...(isApart ? [dirname(process.execPath)] : [])];
    const limits = { hidden: view.hidden, open, writable, ports: [port, apiPort] };
    const [program, ...args] = sandboxed ? enclose(["/bin/sh", "-c", ...inside], limits)! : [text];
    const child = spawn(program!, args, {
      cwd: directory,
      env: {
        ...variables({ PORT: String(port), API_PORT: String(apiPort) }),
        ...(sandboxed && placesIn(temporary)),
      },
      shell: !sandboxed,
      // So that all of its processes can be stopped together.
      detached: !WINDOWS,
      windowsHide: true,
    });
    const server = new WebServer([port, apiPort], child, temporary, isApart ? bridge : undefined);
    try {
      await server.#answers(AbortSignal.any([signal, AbortSignal.timeout(START_LIMIT_MS)]));
      await server.check();
    } catch (error) {
      const log = server.takeLog();
      await server.stop();
      const isLate = (error as Error).name === "TimeoutError";
      const reason = isLate ? `It didn't answer on port ${port} within ${START_LIMIT_MS / 1000} seconds` : (error as Error).message;
      throw new Error([reason, log && `It said:\n${log}`].filter(Boolean).join("\n"));
    }
    return server;
  }

  /** Throws the reason if it doesn't run any more, or if others reach it. */
  async check(): Promise<void> {
    if (this.#problem) throw new Error(this.#problem);
    // On Linux, the sandbox has a network of its own.
    const place = this.#bridge ? null : await findOpenPlace(this.#ports);
    if (place) throw new Error(`Other computers can reach it at ${place}. Have it listen on 127.0.0.1 only`);
  }

  /** Calls this once it has ended, and has said everything. */
  onEnd(listener: () => void): void {
    this.#child.on("close", listener);
  }

  /** All that it has said lately */
  get log(): string {
    return stripVTControlCharacters(this.#wholeLog).trim();
  }

  /** What it has said since the last time */
  takeLog(): string {
    const log = stripVTControlCharacters(this.#log).trim();
    this.#log = "";
    return log;
  }

  async stop(): Promise<void> {
    this.#bridge?.close();
    if (this.#problem === undefined) {
      // The first process can be gone while others still answer. They all hold what the server says.
      const ended = once(this.#child, "close");
      killAll(this.#child.pid!);
      await Promise.race([ended, sleep(END_LIMIT_MS, undefined, { ref: false })]);
    }
    await removeFolder(this.#temporary);
  }

  async #answers(signal: AbortSignal): Promise<void> {
    while (!(await isAnswering(this.address, signal))) {
      if (this.#problem) throw new Error(this.#problem);
      await sleep(ASK_AGAIN_MS, undefined, { signal }).catch(() => signal.throwIfAborted());
    }
  }
}

function killAll(pid: number): void {
  if (WINDOWS) return void spawnSync("taskkill", ["/pid", String(pid), "/t", "/f"]);
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // It has just ended.
  }
}

/** Takes a free port. Returns it. */
async function listen(server: Server): Promise<number> {
  await once(server.listen(0, "127.0.0.1"), "listening");
  return (server.address() as AddressInfo).port;
}

function bridgeTo(path: string): Server {
  return createServer((from) => {
    const to = connect(path);
    from.pipe(to).pipe(from);
    from.on("error", () => to.destroy());
    to.on("error", () => from.destroy());
  });
}

/** The variables of the app without its secrets, and what keeps servers from opening a browser or colouring */
function variables(ports: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...ports, HOST: "127.0.0.1", BROWSER: "none", NO_COLOR: "1" };
  if (!WINDOWS) env.PATH = searchPath().join(":");
  for (const name of [...secretVariables(), "FORCE_COLOR"]) delete env[name];
  return env;
}

/** Where programs in the sandbox keep what they usually have in the home folder */
function placesIn(temporary: string): NodeJS.ProcessEnv {
  const caches = Object.entries(OFFLINE_CACHES).map(([name, folder]) => [name, join(temporary, folder)]);
  return { ...Object.fromEntries(caches), TMPDIR: temporary };
}

/** Any answer counts, also that something is missing. */
function isAnswering(address: string, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const request = get(address, { agent: false, signal }, (response) => {
      response.destroy();
      resolve(true);
    });
    request.on("error", () => resolve(false));
  });
}

/** Where other computers reach one of these ports, or null. A server that listens everywhere answers there. */
async function findOpenPlace(ports: number[]): Promise<string | null> {
  const others = Object.entries(networkInterfaces()).flatMap(([name, all = []]) =>
    all.flatMap(({ address, internal, scopeid }) => (internal ? [] : scopeid ? `${address}%${name}` : address)),
  );
  const places = others.flatMap((host) => ports.map((port) => ({ host, port })));
  const found = await Promise.all(places.map(isReached));
  const place = places[found.indexOf(true)];
  return place ? `${place.host}, port ${place.port}` : null;
}

function isReached(place: { host: string; port: number }): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ ...place, timeout: ADDRESS_LIMIT_MS });
    const end = (isThere: boolean) => () => {
      socket.destroy();
      resolve(isThere);
    };
    socket.on("connect", end(true)).on("error", end(false)).on("timeout", end(false));
  });
}
