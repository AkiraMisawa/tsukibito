// Temporary: finds out why the app sometimes doesn't end on Windows
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import electronPath from "electron";
const flags = process.platform === "linux" ? ["--no-sandbox", "--ozone-platform=headless", "--disable-gpu"] : [];
const exe = electronPath as unknown as string;

console.log("== quitting");
let port = 5200;
let looked = false;
for (const variant of ["", "destroy", "stop", "loaded", "later"]) for (let round = 0; round < 4; round++) {
  const home = join(tmpdir(), `home-${variant}-${round}`);
  mkdirSync(home, { recursive: true });
  port++;
  writeFileSync(join(home, "config.json"), JSON.stringify({ port, language: "en", azure: { baseUrl: "http://127.0.0.1:1", models: [{ id: "gpt-5" }] } }));
  const env = { ...process.env, TSUKIBITO_HOME: home, AZURE_OPENAI_API_KEY: "x", VARIANT: variant, TRACE: join(home, "trace.log") };
  const child = spawn(exe, [...flags, "."], { env, stdio: "ignore" });
  let code: unknown;
  child.on("exit", (value) => (code = value));
  const answers = () => fetch(`http://localhost:${port}`, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false);
  while (!(await answers())) await sleep(200);
  if (round === 3) await sleep(1500);
  const asked = Date.now();
  spawn(exe, [...flags, ".", "--quit"], { env, stdio: "ignore" });
  while (code === undefined && Date.now() - asked < 6_000) await sleep(50);
  console.log(`${variant} ${round}: exit ${code} after ${Date.now() - asked} ms`);
  if (code !== undefined) continue;
  console.log(readFileSync(env.TRACE, "utf8").split("\n").slice(variant ? -8 : -14).join("\n"));
  if (!variant && !looked && process.platform === "win32") {
    looked = true;
    const cdb = "C:\\Program Files (x86)\\Windows Kits\\10\\Debuggers\\x64\\cdb.exe";
    if (!existsSync(cdb)) console.log("no cdb");
    else {
      const { stdout, error } = spawnSync(cdb, ["-pv", "-p", String(child.pid), "-y", "srv*C:\\sym*https://symbols.electronjs.org*https://msdl.microsoft.com/download/symbols", "-c", "~0kc 70;q"], { encoding: "utf8", timeout: 150_000 });
      console.log(error, stdout.slice(-7000));
    }
  }
  child.kill();
}
process.exit();
