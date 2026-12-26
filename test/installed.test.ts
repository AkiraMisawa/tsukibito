import { execFileSync, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { App, root } from "../cli/app.ts";
import { iconsFor } from "../cli/icons.ts";
import { ico } from "../cli/picture.ts";
import { update } from "../cli/update.ts";
import { windowCommand } from "../cli/window.ts";
import { open, page } from "./browser.ts";
import { write } from "./folders.ts";
import { createChat, FIRST, freePort, home, post, restartWith, start, stopped, watchUntil } from "./harness.ts";

const WINDOWS = process.platform === "win32";
const URL = "http://localhost:4321";

/** Runs a command of the app the way npm and the icon do. */
function tsukibito(...args: string[]) {
  const env = { ...process.env, TSUKIBITO_HOME: home };
  const { status, stdout, stderr } = spawnSync(process.execPath, ["cli/main.ts", ...args], { env });
  return { status, output: `${stdout}${stderr}` };
}

test("goes on without a terminal until it is stopped", { tags: ["APP-3", "APP-2"], timeout: 60_000 }, async () => {
  // Any program will do as the browser, because only the app is checked here.
  write("config.json", JSON.stringify({ port: await freePort(), browser: process.execPath }));
  const app = new App(home);
  expect(tsukibito("stop")).toEqual({ status: 0, output: "tsukibito was not running.\n" });

  expect(tsukibito("open")).toEqual({ status: 0, output: "" });
  expect(await app.isRunning()).toBe(true);
  expect(tsukibito("start")).toEqual({ status: 0, output: "" });

  expect(tsukibito("stop")).toEqual({ status: 0, output: "tsukibito has stopped.\n" });
  expect(await app.isRunning()).toBe(false);
});

test("opens a window without tabs, or the usual browser", { tags: ["APP-2"] }, () => {
  const windows = { "ProgramFiles(x86)": "C:\\Program Files (x86)", LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local" };
  const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
  const chrome = "C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe";
  const command = (platform: NodeJS.Platform, programs: string[], browser?: string) =>
    windowCommand(URL, browser, { platform, env: windows, exists: (path) => programs.includes(path) });

  expect(command("win32", [chrome, edge])).toEqual([edge, `--app=${URL}`]);
  expect(command("win32", [chrome])).toEqual([chrome, `--app=${URL}`]);
  expect(command("win32", [chrome, edge], chrome)).toEqual([chrome, `--app=${URL}`]);
  expect(command("win32", [])).toEqual(["explorer.exe", URL]);

  const mac = "/Applications/Google Chrome.app";
  expect(command("darwin", [mac])).toEqual(["open", "-na", mac, "--args", `--app=${URL}`]);
  expect(command("darwin", [])).toEqual(["open", URL]);
  expect(command("linux", ["/usr/bin/google-chrome"])).toEqual(["/usr/bin/google-chrome", `--app=${URL}`]);
  expect(command("linux", [])).toEqual(["xdg-open", URL]);
});

test("does not stop while a reply is in progress", { tags: ["APP-5"] }, async () => {
  await restartWith({ words: Array(40).fill("a"), delayMs: 50 });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "A long story", model: FIRST });

  expect((await post("/api/stop", {})).status).toBe(409);
  expect(stopped).not.toHaveBeenCalled();
  await watchUntil(id, ({ running }) => !running);
  expect((await post("/api/stop", {})).status).toBe(204);
  await vi.waitFor(() => expect(stopped).toHaveBeenCalledOnce());
  await start();
});

test("says why it could not start", { tags: ["APP-6"] }, async () => {
  const other = createServer((_, response) => response.writeHead(404).end()).listen(0, "127.0.0.1");
  await once(other, "listening");
  write("config.json", JSON.stringify({ port: (other.address() as AddressInfo).port }));
  await expect(new App(home).start()).rejects.toThrow(/tsukibito could not start: .*EADDRINUSE/);
  other.close();

  write("config.json", "{");
  expect(tsukibito("start")).toEqual({ status: 1, output: expect.stringContaining("The settings are not valid") });
  expect(tsukibito("begin")).toEqual({ status: 1, output: expect.stringContaining("Usage: npm run setup") });
});

/** Puts the icons of a system into folders of the test, not into those of whoever runs it. */
function createIcons(platform: NodeJS.Platform) {
  const icons = iconsFor(platform)!;
  const folders = [join(home, "icons"), join(home, "login")] as const;
  for (const folder of folders) mkdirSync(folder);
  const places = { icons: folders[0], login: folders[1], home };
  icons.create(places);
  const list = () => folders.flatMap((folder) => readdirSync(folder).map((name) => join(folder, name)));
  return { files: list(), remove: () => (icons.remove(places), list()) };
}

test("makes an icon and starts at login on a Mac", { tags: ["APP-1"] }, () => {
  vi.stubEnv("PATH", "/opt/it's & more:/usr/bin");
  const { files, remove } = createIcons("darwin");
  const [icon, login] = files as [string, string];
  const tool = join(root, "cli", "main.ts");
  const script = readFileSync(join(icon, "Contents", "MacOS", "tsukibito"), "utf8");
  expect(script).toContain("export PATH='/opt/it'\\''s & more:/usr/bin'\n");
  expect(script).toContain(`exec '/usr/bin/env' 'node' '${tool}' 'open' '--icon'\n`);
  const agent = readFileSync(login, "utf8");
  expect(agent).toContain("<string>/opt/it's &amp; more:/usr/bin</string>");
  expect(agent).toContain(`<string>${tool}</string><string>start</string></array>`);
  expect(agent).toContain("<key>RunAtLoad</key><true/>");

  expect(remove()).toEqual([]);
});

test("draws the icon like the one in the browser", { tags: ["APP-1"] }, async () => {
  await open();
  const similar = await page.evaluate(async ([ico, svg]) => {
    const read = async (address: string) => {
      const image = new Image();
      image.src = address;
      await image.decode();
      const context = new OffscreenCanvas(256, 256).getContext("2d")!;
      context.drawImage(image, 0, 0, 256, 256);
      return context.getImageData(0, 0, 256, 256).data;
    };
    const [drawn, original] = [await read(ico!), await read(svg!)];
    return drawn.filter((value, i) => Math.abs(value - original[i]!) < 32).length / drawn.length;
  }, [`data:image/x-icon;base64,${ico().toString("base64")}`, "/icon.svg"]);
  expect(similar).toBeGreaterThan(0.99);
});

test.runIf(iconsFor(process.platform))(
  "starts the app with its icon and at login",
  { tags: ["APP-1", "APP-2"], timeout: 60_000 },
  async () => {
    vi.stubEnv("TSUKIBITO_HOME", home);
    write("config.json", JSON.stringify({ port: await freePort(), browser: process.execPath }));
    const app = new App(home);
    const { files, remove } = createIcons(process.platform);
    // Trying the start at login on a Mac would need a change to the account of whoever runs this.
    for (const file of WINDOWS ? files : files.slice(0, 1)) {
      if (WINDOWS) execFileSync("powershell.exe", ["-Command", "Start-Process $env:FILE"], { env: { ...process.env, FILE: file } });
      else execFileSync("open", ["-W", file]);
      await expect.poll(() => app.isRunning(), { timeout: 20_000 }).toBe(true);
      await app.stop();
    }
    expect(remove()).toEqual([]);
  },
);

test("brings the latest version, also after it failed", { tags: ["APP-4"], timeout: 60_000 }, async () => {
  const [origin, copy] = [join(home, "origin"), join(home, "copy")];
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd: origin });
  /** Publishes a version whose build writes its number, or fails. */
  const publish = (version: string, build = `require("fs").writeFileSync("dist/version", "${version}")`) => {
    const about = { name: "sample", version };
    const lock = { ...about, lockfileVersion: 3, requires: true, packages: { "": about } };
    write("origin/package.json", JSON.stringify({ ...about, scripts: { build: "node build.cjs" } }));
    write("origin/package-lock.json", JSON.stringify(lock));
    write("origin/build.cjs", build);
    write("origin/dist/.gitignore", "*\n!.gitignore\n");
    git("add", ".");
    git("commit", "--quiet", "--message", version);
  };
  mkdirSync(origin);
  git("init", "--quiet");
  publish("1.0.0");
  git("clone", "--quiet", origin, copy);
  const app = { stop: vi.fn(async () => true), start: vi.fn(async () => {}) };
  const built = () => readFileSync(join(copy, "dist", "version"), "utf8");

  expect(await update(app, copy)).toBe(true);
  expect(built()).toBe("1.0.0");
  expect(app.start).toHaveBeenCalledOnce();
  expect(await update(app, copy)).toBe(false);
  expect(app.stop).toHaveBeenCalledOnce();

  publish("1.1.0", "process.exit(1)");
  await expect(update(app, copy)).rejects.toThrow("npm run build");
  await expect(update(app, copy)).rejects.toThrow("npm run build");
  expect(app.start).toHaveBeenCalledTimes(3);
  publish("1.2.0");
  app.stop.mockResolvedValue(false);
  expect(await update(app, copy)).toBe(true);
  expect(built()).toBe("1.2.0");
  expect(app.start).toHaveBeenCalledTimes(3);

  await expect(update(app, home)).rejects.toThrow("Only a clone");
});
