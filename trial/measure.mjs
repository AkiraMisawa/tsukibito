// node trial/measure.mjs <name> <port> <command...>
// Starts the shell with invented data, takes a picture of the screen and lists the processes with their memory.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const [, , name, port, command, ...args] = process.argv;
const out = "trial-results";
mkdirSync(out, { recursive: true });
const home = join(tmpdir(), `home-${name}`);
const env = { ...process.env, TRIAL_PORT: port, TSUKIBITO_HOME: home, AZURE_OPENAI_API_KEY: "sample" };
const windows = process.platform === "win32";
const powershell = (script) => execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8", maxBuffer: 1e8 });

const model = spawn("node", ["trial/demo/demo.ts", home, port, String(Number(port) + 1)], { stdio: "inherit" });
await sleep(1500);
const log = openSync(`${out}/${name}.log`, "w");
const started = Date.now();
let shell, server;
if (name === "edge") {
  server = spawn("node", ["server/main.ts"], { env, stdio: ["ignore", log, log] });
  for (;;) if (await fetch(`http://localhost:${port}`).catch(() => null)) break; else await sleep(100);
}
shell = spawn(command, args, { env, stdio: ["ignore", log, log] });
shell.on("error", (error) => console.log("SHELL ERROR", error));
shell.on("exit", (code) => console.log("shell ended with", code, "after", Date.now() - started, "ms"));
// How fast the server answers while the window is open
const answers = [];
const probe = setInterval(async () => {
  const at = Date.now();
  const status = await fetch(`http://localhost:${port}/api/settings`, { signal: AbortSignal.timeout(5000) }).then((r) => r.status, (e) => e.name);
  answers.push(`${status} ${Date.now() - at}`);
}, 1000);
const filled = new Promise((resolve) => spawn("node", ["trial/demo/fill.ts", port, home], { stdio: "inherit" }).on("exit", resolve));
console.log("fill", await Promise.race([filled, sleep(60000).then(() => "did not finish in 60 s")]));
await sleep(16000);

clearInterval(probe);
console.log("ANSWERS", answers.join(", "));
let processes;
if (windows) {
  processes = JSON.parse(powershell("Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,WorkingSetSize,PrivatePageCount,CommandLine | ConvertTo-Json -Compress"))
    .map((p) => ({ pid: p.ProcessId, parent: p.ParentProcessId, mb: Math.round(p.PrivatePageCount / 1048576), text: p.CommandLine ?? p.Name }));
} else {
  processes = execFileSync("ps", ["-axo", "pid=,ppid=,rss=,command="], { encoding: "utf8" }).trim().split("\n")
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/)).map(([, pid, parent, rss, text]) => ({ pid: +pid, parent: +parent, mb: Math.round(rss / 1024), text }));
}
const family = new Set([shell.pid, server?.pid]);
for (let size = 0; size !== family.size; ) {
  size = family.size;
  for (const { pid, parent } of processes) if (family.has(parent)) family.add(pid);
}
const mine = processes.filter(({ pid, text }) => family.has(pid) || /com\.apple\.WebKit/.test(text));
const lines = mine.map(({ pid, parent, mb, text }) => `${pid}\t${parent}\t${mb} MB\t${text.slice(0, 160)}`);
lines.push(`total ${mine.reduce((sum, { mb }) => sum + mb, 0)} MB (${windows ? "private" : "rss"})`);
writeFileSync(`${out}/${name}.processes.txt`, lines.join("\n"));

try {
  if (windows) {
    powershell(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save("$pwd\\${out}\\${name}.jpg", [System.Drawing.Imaging.ImageFormat]::Jpeg)`);
  } else if (process.platform === "darwin") {
    execFileSync("screencapture", ["-x", "-t", "jpg", `${out}/${name}.jpg`]);
    execFileSync("sips", ["-Z", "1600", "-s", "formatOptions", "60", `${out}/${name}.jpg`]);
  }
} catch (error) { console.log("no picture", error.message); }

// The picture goes into the log in pieces, because the storage of artifacts can't be reached from everywhere.
if (process.platform !== "linux") for (const piece of readFileSync(`${out}/${name}.jpg`).toString("base64").match(/.{1,2000}/g)) console.log(`PIC ${piece}`);
console.log(readFileSync(`${out}/${name}.log`, "utf8").slice(0, 4000));
console.log(lines.join("\n"));
for (const child of [shell, server, model]) child?.kill();
if (windows) try { execFileSync("taskkill", ["/T", "/F", "/PID", String(shell.pid)]); } catch {}
process.exit(0);
