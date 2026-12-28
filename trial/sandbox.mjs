// Starts a command in a sandbox of the app, and returns the port on which only this computer reaches its server.
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Runs in the sandbox on Linux, which has a network of its own, and lets the app in by a file */
const DOOR = `
const net = require("node:net");
net.createServer((from) => {
  const to = net.connect(Number(process.argv[2]), "localhost");
  from.pipe(to).pipe(from);
  from.on("error", () => to.destroy());
  to.on("error", () => from.destroy());
}).listen(process.argv[1]);
`;

export const freePort = () => new Promise((resolve) => {
  const server = createServer().listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

export async function start(command, { directory, env, say }) {
  const temporary = realpathSync(mkdtempSync(join(tmpdir(), "server-")));
  const ports = { PORT: await freePort(), API_PORT: await freePort(), THIRD_PORT: await freePort() };
  const all = { ...process.env, ...env, ...Object.fromEntries(Object.entries(ports).map(([k, v]) => [k, String(v)])), TMPDIR: temporary };
  if (process.versions.electron) all.ELECTRON_RUN_AS_NODE = "1";
  let program, port = ports.PORT, bridge;
  if (process.platform === "linux") {
    const doorPath = join(temporary, "door");
    const script = `"$NODE" -e "$DOOR" "$DOOR_PATH" "$PORT" & exec "$@"`;
    Object.assign(all, { DOOR, DOOR_PATH: doorPath, NODE: process.execPath });
    program = ["bwrap", "--die-with-parent", "--new-session", "--unshare-net", "--unshare-pid", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc",
      "--bind", directory, directory, "--bind", temporary, temporary, "--chdir", directory, "--", "/bin/sh", "-c", script, "sh", ...command];
    bridge = createServer((from) => {
      const to = connect(doorPath);
      from.pipe(to).pipe(from);
      from.on("error", () => to.destroy());
      to.on("error", () => from.destroy());
    });
    port = await new Promise((resolve) => bridge.listen(0, "127.0.0.1", () => resolve(bridge.address().port)));
  } else if (process.platform === "darwin") {
    const local = Object.values(ports);
    const rules = [
      "(version 1)", "(allow default)", "(deny network*)", "(deny file-write*)",
      // A server can listen everywhere, but only this computer gets an answer.
      `(allow network-bind (local ip "${process.env.BIND ?? "*:*"}"))`,
      `(allow network-inbound (local ip "localhost:*"))`,
      ...local.map((one) => `(allow network-outbound (remote ip "localhost:${one}"))`),
      `(allow file-write* (subpath "/dev") (subpath (param "WORK")) (subpath (param "TEMP")))`,
    ];
    program = ["sandbox-exec", "-D", `WORK=${directory}`, "-D", `TEMP=${temporary}`, "-p", rules.join(""), ...command];
  } else {
    program = command; // There is none.
  }
  const child = spawn(program[0], program.slice(1), { cwd: directory, env: all, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (text) => say(String(text)));
  child.stderr.on("data", (text) => say(String(text)));
  child.on("error", (error) => say("ERROR " + error.message));
  child.on("exit", (code, signal) => say(`EXIT ${code} ${signal}`));
  const stop = async () => {
    bridge?.close();
    const gone = new Promise((resolve) => child.exitCode !== null || child.signalCode ? resolve() : child.once("exit", resolve));
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"]);
    else try { process.kill(-child.pid, "SIGKILL"); } catch {}
    await gone;
    rmSync(temporary, { recursive: true, force: true, maxRetries: 5 });
  };
  return { port, ports, stop, child };
}
