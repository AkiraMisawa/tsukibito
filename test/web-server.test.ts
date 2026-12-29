import { once } from "node:events";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { removeFolder } from "../server/files.ts";
import { programFolders } from "../server/sandbox.ts";
import { WebServer } from "../server/webServer.ts";
import { copyWebApp } from "./web-app/start.ts";

/** Whether this computer has a sandbox for servers */
const SANDBOX = await WebServer.hasSandbox();
/** How others in its network reach this computer */
const OUTSIDE = Object.values(networkInterfaces()).flat().find((one) => one?.family === "IPv4" && !one.internal)?.address;

/** A folder of the app with a copy in it. The server sees nothing else of the folder. */
function makePlace() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "tsukibito-")));
  onTestFinished(() => removeFolder(home));
  return { home, directory: copyWebApp(join(home, "work", "app")) };
}

async function start(command: string, directory: string, { sandboxed = SANDBOX, signal = new AbortController().signal, hidden = [homedir()] } = {}) {
  const view = { hidden, open: programFolders() };
  const server = await WebServer.start(command, { directory, view, sandboxed, signal });
  onTestFinished(() => server.stop());
  return server;
}

const reasonOf = (started: Promise<unknown>) => started.then(() => "It started", ({ message }: Error) => message);

/** Asks the web app of the tests, see web-app/server.mjs */
async function ask({ address }: { address: string }, path: string, query: Record<string, string> = {}): Promise<string> {
  return (await fetch(`${address}${path}?${new URLSearchParams(query)}`)).text();
}

async function listen(server: Server, host: string): Promise<string> {
  onTestFinished(() => void server.close());
  await once(server.listen(0, host), "listening");
  return `:${(server.address() as AddressInfo).port}/`;
}

test("a server in the sandbox reaches nothing but itself", { tags: ["WEB-2"], skip: !SANDBOX }, async () => {
  const { home, directory } = makePlace();
  const server = await start("node server.mjs $API_PORT & node server.mjs $PORT", directory, { hidden: [homedir(), home] });
  const { PORT, API_PORT } = JSON.parse(await ask(server, "/variables"));
  const reaches = (address: string) => ask(server, "/reaches", { address });
  await expect.poll(() => reaches(`http://localhost:${API_PORT}/`)).toBe("reached");
  expect(await reaches(`http://localhost:${PORT}/`)).toBe("reached");

  const others = createServer((_, response) => response.end("reached"));
  const port = await listen(others, "0.0.0.0");
  expect(await (await fetch(`http://127.0.0.1${port}`)).text()).toBe("reached");
  for (const host of ["127.0.0.1", "localhost", ...(OUTSIDE ? [OUTSIDE] : [])]) {
    expect(await reaches(`http://${host}${port}`), host).toMatch(/^E(CONNREFUSED|NETUNREACH|PERM)$/);
  }
});

test("a server in the sandbox sees and changes only its copy", { tags: ["WEB-2"], skip: !SANDBOX }, async () => {
  vi.stubEnv("SOME_TOKEN", "abc");
  onTestFinished(() => void vi.unstubAllEnvs());
  const { home, directory } = makePlace();
  const secret = join(home, "config.json");
  writeFileSync(secret, "{}");
  const server = await start("node server.mjs $PORT", directory, { hidden: [homedir(), home] });
  expect(await ask(server, "/sees", { file: secret })).toMatch(/^E(NOENT|PERM)$/);
  expect(await ask(server, "/writes", { file: join(directory, "new.txt") })).toBe("done");
  expect(await ask(server, "/writes", { file: join(home, "new.txt") })).toMatch(/^E(PERM|ROFS)$|done/);
  expect(() => realpathSync(join(home, "new.txt"))).toThrow("ENOENT");
  const variables = JSON.parse(await ask(server, "/variables"));
  expect(variables).not.toHaveProperty("SOME_TOKEN");
  expect(await ask(server, "/writes", { file: join(variables.TMPDIR, "new.txt") })).toBe("done");
});

test("a server in the sandbox gets no other program to work for it", { tags: ["WEB-2"], skip: !SANDBOX }, async () => {
  const { directory } = makePlace();
  const server = await start("node server.mjs $PORT", directory);
  if (process.platform === "darwin") {
    const open = new URLSearchParams([["program", "open"], ["with", "-g"], ["with", directory]]);
    expect(await (await fetch(`${server.address}/starts?${open}`)).text()).not.toBe("0");
  } else {
    // Programs such as Docker and the desktop listen on files there.
    expect(await ask(server, "/lists", { folder: "/run" })).toBe("[]");
    const { TMPDIR } = JSON.parse(await ask(server, "/variables"));
    const inTemporary = JSON.parse(await ask(server, "/lists", { folder: "/tmp" })) as string[];
    expect(inTemporary.every((name) => [TMPDIR, directory].some((path) => path.startsWith(join("/tmp", name))))).toBe(true);
  }
});

test("a server ends with everything that it has started", { tags: ["WEB-3"] }, async () => {
  const { directory } = makePlace();
  const both = process.platform === "win32" ? "start /b node server.mjs $API_PORT & node server.mjs $PORT" : "node server.mjs $API_PORT & node server.mjs $PORT";
  const server = await start(both, directory, { sandboxed: false });
  expect(server.takeLog()).toContain("Ready on");
  expect(server.takeLog()).toBe("");
  const second = `http://localhost:${JSON.parse(await ask(server, "/variables")).API_PORT}/`;
  const isThere = (address: string) => fetch(address).then(() => true, () => false);
  await expect.poll(() => isThere(second)).toBe(true);
  await server.stop();
  expect([await isThere(server.address), await isThere(second)]).toEqual([false, false]);
  await expect(server.check()).rejects.toThrow("It has ended");
});

test("a server that others reach is stopped", { tags: ["WEB-3"], skip: !OUTSIDE }, async () => {
  const { directory } = makePlace();
  // On Linux, the sandbox has a network that nobody else reaches.
  const sandboxed = SANDBOX && process.platform === "darwin";
  const reason = await reasonOf(start("node server.mjs $PORT 0.0.0.0", directory, { sandboxed }));
  expect(reason).toContain(`Other computers can reach it at `);
  expect(reason).toContain("Have it listen on 127.0.0.1 only\nIt said:\nReady on");
});

test("the expert learns why a server didn't start", { tags: ["WEB-1"] }, async () => {
  const { directory } = makePlace();
  expect(await reasonOf(start("node nothing.mjs", directory))).toMatch(/^It has ended with exit code 1\nIt said:\n[^]*nothing\.mjs/);
  const signal = AbortSignal.timeout(500);
  const silent = start(`node -e "setTimeout(() => {}, 60000)"`, directory, { signal });
  expect(await reasonOf(silent)).toMatch(/^It didn't answer on port \d+/);
});
