// Temporary: uses the installed app on a real Windows and macOS the way its user does.
import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const WINDOWS = process.platform === "win32";
const work = join(tmpdir(), "trial");
const [origin, copy] = [join(work, "origin"), join(work, "with space", "tsukibito")];
mkdirSync(join(work, "with space"), { recursive: true });
const run = (command, cwd = copy) => {
  const at = Date.now();
  const { status, stdout, stderr, error } = spawnSync(command, { cwd, shell: true, encoding: "utf8", timeout: 150_000 });
  if (error) { console.log("ERROR", error.message); console.log(processes()); }
  console.log(`\n${new Date().toISOString().slice(11, 19)} $ ${command}  -> ${status}, ${((Date.now() - at) / 1000).toFixed(1)} s\n${(stdout + stderr).trim().split("\n").slice(-12).join("\n")}`);
  return status;
};
const processes = () => WINDOWS ? powershell("Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'node|cmd|powershell|msedge|copilot|git' -and $_.CommandLine -notmatch '--type=' } | ForEach-Object { '' + $_.ProcessId + ' < ' + $_.ParentProcessId + ' ' + $_.CreationDate.ToString('HH:mm:ss') + ' ' + $_.CommandLine }") : "";
const running = async () => fetch("http://localhost:4321/api/settings").then((r) => r.ok, () => false);
const until = async (wanted, what) => {
  for (let i = 0; i < 200; i++) { if ((await running()) === wanted) return console.log(`OK   ${what} (${(i / 10).toFixed(1)} s)`); await sleep(100); }
  console.log(`FAIL ${what}`); process.exitCode = 1;
};
const powershell = (script) => execFileSync("powershell.exe", ["-NoProfile", "-Command", script], { encoding: "utf8", timeout: 60_000 }).trim();
const windows = () => WINDOWS
  ? powershell("Get-Process | Where-Object MainWindowTitle | ForEach-Object { $_.ProcessName + ' | ' + $_.MainWindowTitle }")
  : spawnSync("sh", ["-c", "ps -axo command | grep -- '--app=' | grep -v grep | cut -c1-160 | head -3; ps -axo command | grep 'server/main' | grep -v grep | cut -c1-200"], { encoding: "utf8" }).stdout.trim();
const picture = async (name) => {
  const file = join(work, `${name}.png`);
  if (WINDOWS) powershell(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $c=[Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|?{$_.MimeType -eq 'image/jpeg'}; $p=New-Object Drawing.Imaging.EncoderParameters 1; $p.Param[0]=New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality),70L; $i.Save('${file}',$c,$p)`);
  else { spawnSync("screencapture", ["-x", file]); spawnSync("sips", ["-Z", "1400", "-s", "format", "jpeg", "-s", "formatOptions", "60", file, "--out", file]); }
  if (!existsSync(file)) return console.log("no picture", name);
  for (const line of readFileSync(file).toString("base64").match(/.{1,3000}/g)) { process.stdout.write(`PIC ${name} ${line}\n`); }
  await sleep(500);
};
const git = (...args) => execFileSync("git", ["-c", "user.name=Trial", "-c", "user.email=trial@example.com", ...args], { cwd: origin });

execFileSync("git", ["clone", "--quiet", process.cwd(), origin]);
git("checkout", "-q", "-B", "main");
execFileSync("git", ["clone", "--quiet", origin, copy]);
const home = join(homedir(), ".tsukibito");
mkdirSync(home, { recursive: true });
writeFileSync(join(home, "config.json"), JSON.stringify({ language: "en", azure: { baseUrl: "https://example.openai.azure.com", models: [{ id: "gpt-5" }] } }));

run("npm ci --no-audit --no-fund");
if (!WINDOWS) {
  const chrome = join(homedir(), "Library", "Application Support", "Google", "Chrome");
  mkdirSync(chrome, { recursive: true });
  writeFileSync(join(chrome, "First Run"), "");
}
if (!WINDOWS) spawnSync("xattr", ["-dr", "com.apple.quarantine", "/Applications/Google Chrome.app"]);
if (process.argv[2] === "pictures") {
  run("npx vite build --logLevel error");
  // The invented data that the pictures of other pull requests show too
  const demo = spawn(process.execPath, [".github/demo/demo.ts", home, "4321", "4701"], { stdio: "inherit" });
  await sleep(1500);
  writeFileSync(join(home, "config.json"), JSON.stringify({ language: "en", azure: { baseUrl: "http://127.0.0.1:4701", models: [{ id: "gpt-5" }, { id: "gpt-5-mini" }] }, prices: { "gpt-5": { input: 1.25, cached: 0.125, output: 10 } } }));
  await promisify(execFile)(process.execPath, [join(copy, "cli", "main.ts"), "setup"], { timeout: 60_000 }).then(console.log, (error) => console.log("setup", error.message));
  await promisify(execFile)(process.execPath, [".github/demo/fill.ts", "4321", home], { timeout: 60_000 }).then(console.log, (error) => console.log("fill", error.message));
  await sleep(3000);
  console.log("windows:\n" + windows());
  await picture("window");
  if (WINDOWS) {
    powershell("(New-Object -ComObject WScript.Shell).SendKeys('^{ESC}')"); await sleep(2000); powershell("(New-Object -ComObject WScript.Shell).SendKeys('tsukibito')"); await sleep(6000); await picture("start-menu");
    powershell("(New-Object -ComObject WScript.Shell).SendKeys('{ESC}')");
    powershell("Start-Process explorer.exe ([Environment]::GetFolderPath('Programs'))"); await sleep(4000); await picture("folder");
  } else { spawnSync("open", [join(homedir(), "Applications")]); await sleep(4000); await picture("folder"); }
  run("npm stop");
  demo.kill();
  process.exit(0);
}
run("npx vite build --logLevel error");
run("npm run setup");
await until(true, "runs after setup");
await sleep(8000);
console.log("windows:\n" + windows());
await picture("setup");

const places = WINDOWS
  ? powershell("'Programs','Startup' | ForEach-Object { [Environment]::GetFolderPath($_) }").split(/\r?\n/)
  : [join(homedir(), "Applications"), join(homedir(), "Library", "LaunchAgents")];
for (const place of places) console.log(place, readdirSync(place).filter((name) => name.startsWith("tsukibito")));

run("npm stop");
await until(false, "stops");
run("npm stop");

const icon = join(places[0], WINDOWS ? "tsukibito.lnk" : "tsukibito.app");
if (WINDOWS) powershell(`Start-Process '${icon}'`); else spawnSync("open", [icon]);
await until(true, "starts with the icon");
await sleep(6000);
console.log("windows:\n" + windows());
await picture("icon");
if (WINDOWS) {
  powershell("Start-Process explorer.exe ([Environment]::GetFolderPath('Programs'))"); await sleep(4000); await picture("folder");
  powershell("(New-Object -ComObject WScript.Shell).SendKeys('^{ESC}')"); await sleep(1500); powershell("(New-Object -ComObject WScript.Shell).SendKeys('tsukibito')"); await sleep(5000); await picture("start-menu");
} else { spawnSync("open", [join(homedir(), "Applications")]); await sleep(4000); await picture("folder"); }

run("npm stop");
await until(false, "stops again");
if (WINDOWS) powershell(`Start-Process '${join(places[1], "tsukibito.lnk")}'`);
else run(`launchctl bootstrap gui/$(id -u) "${join(places[1], "tsukibito.plist")}"`);
await until(true, "starts as at login");
await sleep(5000);
console.log("windows:\n" + windows());
if (!WINDOWS) run(`launchctl print gui/$(id -u)/tsukibito | grep -E 'state|exit'`);
await until(true, "goes on after the login item has ended");

run("npm run update");
writeFileSync(join(origin, "web", "index.html"), readFileSync(join(origin, "web", "index.html"), "utf8").replace(/<title>.*<\/title>/, "<title>newer</title>"));
git("commit", "-qam", "Newer");
run("npm run update");
await until(true, "runs after the update");
console.log((await (await fetch("http://localhost:4321/")).text()).match(/<title>.*<\/title>/)[0]);
run("npm run update");

writeFileSync(join(home, "config.json"), "{ broken");
run("npm stop");
if (WINDOWS) powershell("Get-Process node | ForEach-Object { $_.Path }");
writeFileSync(join(home, "config.json"), JSON.stringify({ language: "en" }));
run("npm stop");
await until(false, "stops before the broken start");
writeFileSync(join(home, "config.json"), "{ broken");
if (WINDOWS) powershell(`Start-Process '${icon}'`); else spawnSync("open", [icon]);
await sleep(6000);
console.log("log: " + readFileSync(join(home, "app.log"), "utf8"));
console.log("windows:\n" + windows());
await picture("broken");
writeFileSync(join(home, "config.json"), "{}");
run("npm run remove");
for (const place of places) console.log(place, readdirSync(place).filter((name) => name.startsWith("tsukibito")));
console.log("data:", readdirSync(home));
