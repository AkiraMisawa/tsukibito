// Installs the app that `npm run pack` has made with the command from README.md, updates it from its own
// menu and removes it. Runs in .github/workflows/desktop.yml, on a computer that is thrown away.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { open, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { homeDirectory, loadConfig } from "../server/config.ts";
import { readIfExists } from "../server/files.ts";
import { iconMenu, launch } from "./electron.ts";

if (!process.env.CI) throw new Error("This would replace and remove the app that you use.");

const WINDOWS = process.platform === "win32";
const LINUX = process.platform === "linux";
const NEXT = "99.0.0";
const REGISTRY = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion";

const files = createServer(async ({ url }, response) => {
  if (url === "/latest.json") response.end(JSON.stringify({ version: NEXT }));
  else response.end(await readFile(join("out", url!)));
}).listen(0, "127.0.0.1");
await once(files, "listening");
const builds = `http://127.0.0.1:${(files.address() as AddressInfo).port}`;

const data = join(homedir(), ".local", "share");
const folder = WINDOWS
  ? join(process.env.LOCALAPPDATA!, "Programs", "tsukibito")
  : LINUX
    ? join(data, "tsukibito")
    : join(homedir(), "Applications", "tsukibito.app");
const program = join(folder, WINDOWS ? "tsukibito.exe" : LINUX ? "tsukibito" : "Contents/MacOS/tsukibito");
/** What the app writes on Linux, for the list of apps and for the login */
const entries = [join(data, "applications"), join(homedir(), ".config", "autostart")].map((path) => {
  return join(path, "tsukibito.desktop");
});
const home = homeDirectory();

const powershell = (script: string) => run("powershell.exe", "-NoProfile", "-Command", script);

await step("installs", async () => {
  if (WINDOWS) await powershell(`$url = '${builds}'; irm "$url/install.ps1" | iex`);
  else await run("/bin/sh", "-c", `curl -fsSL ${builds}/install.sh | sh -s ${builds}`);
  await until(answers);
});

// GitHub's Macs don't check who has signed a library, so the app starts there with signatures that others refuse.
if (process.platform === "darwin") {
  await step("has signatures that every Mac accepts", async () => {
    // Without --continue, it ends at the first script, because that has no signature.
    const codesign = "codesign --continue -d -vv";
    const programs = `find "${folder}" -type f \\( -perm +111 -o -name "*.node" \\) -exec ${codesign} {} +`;
    const signatures = await run("/bin/sh", "-c", `${programs} 2>&1 | grep -E "^(Executable|TeamIdentifier)=|flags="`);
    assert.match(signatures, /\/tsukibito\n.*\(adhoc\)/);
    for (const name of ["copilot-runtime", "runtime\\.node"]) {
      assert.match(signatures, new RegExp(`/${name}\n.*\nTeamIdentifier=VEKTX9H2N7`), "GitHub's signature must stay");
    }
    // With the hardened runtime, a program loads only libraries of its own team, and "adhoc" has none.
    assert.doesNotMatch(signatures, /adhoc,runtime/);
  });
}

await step("ends when a script asks for it", async () => {
  await run(program, "--quit");
  await until(async () => !(await answers()));
});

await step("updates from its menu", async () => {
  const electron = await launch(home, { env: { TSUKIBITO_BUILDS: builds }, program });
  const process = electron.process();
  process.stderr!.on("data", (text) => console.error(`The app says: ${text}`));
  const openAtLogin = LINUX
    ? entries.every((path) => existsSync(path))
    : await electron.evaluate(({ app }) => app.getLoginItemSettings({ args: ["--hidden"] }).openAtLogin);
  assert(openAtLogin, "It must start at login");
  // The library for speech runs if it refuses a file that is no model.
  const refusal = await electron.evaluate(async ({ app }) => {
    const { fork } = globalThis.process.getBuiltinModule("node:child_process");
    const program = `${app.getAppPath()}/server/speechProcess.ts`;
    const child = fork(program, [app.getPath("exe")], { serialization: "advanced" });
    const ended = new Promise<object>((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
    const answered = new Promise<object>((resolve) => child.on("message", resolve));
    child.send({ id: 1, samples: new Float32Array(1), hints: [] });
    const answer = await Promise.race([answered, ended]);
    child.kill();
    return JSON.stringify(answer);
  });
  assert.match(refusal, /loading model/);
  const update = `Update to ${NEXT}`;
  await until(async () => (await iconMenu(electron)).includes(update));
  // Something else, such as a virus scanner, may still read a file when the app has ended.
  const file = await open(program);
  await iconMenu(electron, update);
  await until(() => process.exitCode !== null);
  await sleep(5000);
  await file.close();
  await until(answers);
  if (!WINDOWS) return;
  const link = "$([Environment]::GetFolderPath('Programs'))\\tsukibito.lnk";
  assert.equal(await powershell(`(New-Object -ComObject WScript.Shell).CreateShortcut("${link}").TargetPath`), program);
});

await step("goes away", async () => {
  if (WINDOWS) {
    const command = await powershell(`(Get-ItemProperty ${REGISTRY}\\Uninstall\\tsukibito).UninstallString`);
    await run("cmd.exe", "/d", "/c", command);
    const left = await powershell(
      `(Get-ItemProperty ${REGISTRY}\\Run).tsukibito; Get-ChildItem ([Environment]::GetFolderPath('Programs')) tsukibito* -Name`,
    );
    assert.equal(left, "");
  } else {
    await run(program, "--quit");
    await until(async () => !(await answers()));
    await rm(folder, { recursive: true });
    if (LINUX) await Promise.all(entries.map((path) => rm(path)));
  }
  assert(!existsSync(folder));
  assert(existsSync(home), "The data must stay");
});
process.exit();

async function step(name: string, work: () => Promise<void>): Promise<void> {
  const started = Date.now();
  try {
    await work();
  } catch (error) {
    // What the script says that the app has started
    console.error(readIfExists(join(home, "update.log")));
    throw error;
  }
  console.log(`${name}: ${((Date.now() - started) / 1000).toFixed(1)} s`);
}

function answers(): Promise<boolean> {
  const signal = AbortSignal.timeout(5000);
  return fetch(`http://localhost:${loadConfig(home).port}`, { signal }).then(Boolean, () => false);
}

async function until(condition: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 120_000;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(`This never came true: ${condition}`);
    await sleep(200);
  }
}

/** Runs a program as if Node.js and everything else that developers have was missing. */
async function run(name: string, ...args: string[]): Promise<string> {
  const system = process.env.SystemRoot;
  const PATH = WINDOWS
    ? `${system}\\System32;${system}\\System32\\WindowsPowerShell\\v1.0`
    : "/usr/bin:/bin:/usr/sbin:/sbin";
  // The value for the newer PowerShell of the runner would break the one that Windows has.
  const env = { ...process.env, PATH, Path: PATH, PSModulePath: undefined };
  const options = { env, windowsVerbatimArguments: name === "cmd.exe" };
  const child = spawn(name, args, { ...options, stdio: ["ignore", "pipe", "inherit"] });
  let output = "";
  child.stdout.on("data", (text) => {
    process.stdout.write(text);
    output += text;
  });
  // Not "close", because the app that a script starts may keep the output open.
  const [code] = await once(child, "exit");
  assert.equal(code, 0, `${name} ${args.join(" ")}`);
  return output.trim();
}
