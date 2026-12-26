// Temporary: finds out why the app sometimes doesn't end on Windows
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import electronPath from "electron";
const exe = electronPath as unknown as string;
const powershell = (script: string) => execFileSync("powershell.exe", ["-NoProfile", "-Command", script], { encoding: "utf8", timeout: 60_000 }).trim();

console.log("== detached PowerShell");
for (const [name, program, args, options] of [
  ["detached", "powershell.exe", [], { detached: true, windowsHide: true, stdio: "ignore" }],
  ["detached shown", "powershell.exe", [], { detached: true, stdio: "ignore" }],
  ["cmd", "cmd.exe", ["/d", "/c", "powershell.exe"], { windowsHide: true, stdio: "ignore" }],
] as const) {
  const file = join(tmpdir(), `${name}.txt`);
  const started = Date.now();
  const child = spawn(program, [...args, "-NoProfile", "-Command", `try { Start-Sleep 1; [IO.File]::WriteAllText($env:FILE, 'ran'); throw ('No' + ' space') } catch { [IO.File]::AppendAllText($env:FILE, $_); exit 3 }`], { ...options, env: { ...process.env, FILE: file } });
  const code = await new Promise((done) => child.on("exit", done));
  console.log(name, "exit", code, Date.now() - started, "ms", existsSync(file) && readFileSync(file, "utf8"));
}

console.log("== quitting");
let port = 5200;
for (let round = 0; round < 8; round++) {
  const home = join(tmpdir(), `home-${round}`);
  mkdirSync(home, { recursive: true });
  port++;
  writeFileSync(join(home, "config.json"), JSON.stringify({ port, language: "en", azure: { baseUrl: "http://127.0.0.1:1", models: [{ id: "gpt-5" }] } }));
  const env = { ...process.env, TSUKIBITO_HOME: home, AZURE_OPENAI_API_KEY: "x", TRACE: join(home, "trace.log") };
  const child = spawn(exe, ["."], { env, stdio: "ignore" });
  let code: unknown;
  child.on("exit", (value) => (code = value));
  const answers = () => fetch(`http://localhost:${port}`, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false);
  while (!(await answers())) await sleep(200);
  if (round % 2) await sleep(3000);
  const asked = Date.now();
  spawn(exe, [".", "--quit"], { env, stdio: "ignore" });
  while (code === undefined && Date.now() - asked < 12_000) { if (round < 4) await answers(); await sleep(100); }
  console.log(`round ${round}: exit ${code} after ${Date.now() - asked} ms`);
  if (code !== undefined) continue;
  console.log(readFileSync(env.TRACE, "utf8").split("\n").slice(-25).join("\n"));
  console.log(powershell(`Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*electron*' -or $_.ParentProcessId -eq ${child.pid} } | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.Name) " + $_.CommandLine.Substring(0, [Math]::Min(150, $_.CommandLine.Length)) }`));
  console.log(powershell(`(Get-Process -Id ${child.pid}).Threads | Group-Object WaitReason | ForEach-Object { "$($_.Name) $($_.Count)" }; (Get-Process -Id ${child.pid}).Responding`));
  child.kill();
}
process.exit();
