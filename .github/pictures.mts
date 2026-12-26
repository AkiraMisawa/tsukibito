// Temporary: pictures of the installed app on real systems, with invented data
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { iconMenu, launch } from "../test/electron.ts";
const WINDOWS = process.platform === "win32";
const powershell = (script: string) => execFileSync("powershell.exe", ["-NoProfile", "-Command", script], { encoding: "utf8", timeout: 60_000 }).trim();
const input = (script: string) => powershell(`Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);'; ${script}`);
const picture = async (name: string) => {
  const file = join(tmpdir(), `${name}.jpg`);
  if (WINDOWS) powershell(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $c=[Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|?{$_.MimeType -eq 'image/jpeg'}; $p=New-Object Drawing.Imaging.EncoderParameters 1; $p.Param[0]=New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality),75L; $i.Save('${file}',$c,$p)`);
  else { spawnSync("screencapture", ["-x", "-t", "jpg", file]); spawnSync("sips", ["-Z", "1600", "-s", "formatOptions", "65", file, "--out", file]); }
  if (!existsSync(file)) return console.log("no picture", name);
  for (const line of readFileSync(file).toString("base64").match(/.{1,3000}/g)!) process.stdout.write(`PIC ${name} ${line}\n`);
  await sleep(300);
};
const program = WINDOWS ? join(process.env.LOCALAPPDATA!, "Programs", "tsukibito", "tsukibito.exe") : join(homedir(), "Applications", "tsukibito.app", "Contents", "MacOS", "tsukibito");
if (WINDOWS) {
  powershell(`New-Item (Split-Path '${join(program, "..")}') -ItemType Directory -Force | Out-Null; & $env:SystemRoot\\System32\\tar.exe -xf out\\tsukibito-win32-x64.zip -C (New-Item '${join(program, "..")}' -ItemType Directory -Force)`);
  powershell(`Set-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize AppsUseLightTheme 1`);
} else execFileSync("sh", ["-c", "mkdir -p ~/Applications && unzip -q out/tsukibito-darwin-arm64.zip -d ~/Applications"]);
let version = "";
createServer((_, response) => (version ? response.end(JSON.stringify({ version })) : response.writeHead(404).end())).listen(8099);
const home = join(homedir(), ".tsukibito");
const demo = spawn(process.execPath, [".github/demo/demo.ts", home, "4321", "4701"], { stdio: "inherit" });
await sleep(1500);
writeFileSync(join(home, "config.json"), JSON.stringify({ language: "en", azure: { baseUrl: "http://127.0.0.1:4701", models: [{ id: "gpt-5" }, { id: "gpt-5-mini" }] }, prices: { "gpt-5": { input: 1.25, cached: 0.125, output: 10 } } }));
const options = { program, env: { TSUKIBITO_BUILDS: "http://127.0.0.1:8099" } };
let electron = await launch(home, options);
electron.process().stderr!.on("data", (text) => /otif/.test(text) && console.log(String(text)));
await new Promise((done) => spawn(process.execPath, [".github/demo/fill.ts", "4321", home], { stdio: "inherit" }).on("exit", done));
const size = (width: number, height: number) => electron.evaluate(({ BrowserWindow }, [width, height]) => { const w = BrowserWindow.getAllWindows()[0]!; w.setSize(width!, height!); w.center(); w.show(); w.focus(); }, [width, height]);
if (WINDOWS) powershell("$w = Add-Type -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport(\"kernel32.dll\")] public static extern IntPtr GetConsoleWindow();' -Name W -PassThru; Get-Process | Where-Object { $_.MainWindowTitle -and $_.ProcessName -ne 'tsukibito' } | ForEach-Object { [void]$w::ShowWindow($_.MainWindowHandle, 6) }");
await size(960, 660); await sleep(3000);
await picture("window");
await iconMenu(electron, "Quit");
await sleep(2500);
await picture("question");
if (WINDOWS) spawnSync("taskkill", ["/pid", String(electron.process().pid), "/t", "/f"]); else electron.process().kill("SIGKILL");
await sleep(4000);
version = "0.2.0";
electron = await launch(home, options);
console.log("from the app", await electron.evaluate(({ Notification }) => new Promise((done) => {
  const shown = new Notification({ title: "tsukibito 0.2.0 is ready", body: "Click here to install it." });
  (globalThis as any).shown = shown; shown.on("show", () => done("show")); shown.on("failed", (_, error) => done(`failed ${error}`));
  setTimeout(() => done("nothing"), 5000);
  shown.show();
})));
console.log("from the page", await (await electron.firstWindow()).evaluate(() => new Promise((done) => {
  const shown = new Notification("Desk support", { body: "Desk support is waiting for your reply." });
  shown.onshow = () => done(`show ${Notification.permission}`); shown.onerror = () => done(`error ${Notification.permission}`);
  setTimeout(() => done(`nothing ${Notification.permission}`), 5000);
})));
if (WINDOWS) {
  powershell(`Get-Process | Where-Object MainWindowTitle -eq 'System Properties' | ForEach-Object { [void]$_.CloseMainWindow() }`);
  input("[W.U]::keybd_event(0x5B,0,0,[UIntPtr]::Zero); [W.U]::keybd_event(0x4E,0,0,[UIntPtr]::Zero); [W.U]::keybd_event(0x4E,0,2,[UIntPtr]::Zero); [W.U]::keybd_event(0x5B,0,2,[UIntPtr]::Zero)");
} else console.log(spawnSync("osascript", ["-e", 'tell application "System Events" to tell application process "ControlCenter" to click (first menu bar item of menu bar 1 whose description is "Clock")'], { encoding: "utf8", timeout: 20_000 }));
await size(960, 660);
await sleep(2500);
await picture("notifications");
if (WINDOWS) input("[W.U]::keybd_event(0x1B,0,0,[UIntPtr]::Zero); [W.U]::keybd_event(0x1B,0,2,[UIntPtr]::Zero)");
await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.hide());
await sleep(1500);
if (WINDOWS) input("[void][W.U]::SetCursorPos(806,744); Start-Sleep -Milliseconds 300; [W.U]::mouse_event(2,0,0,0,[UIntPtr]::Zero); [W.U]::mouse_event(4,0,0,0,[UIntPtr]::Zero); Start-Sleep 1; [void][W.U]::SetCursorPos(806,690)");
await sleep(1000);
await picture("notification");
await electron.evaluate(({ app, screen }) => {
  const { createRequire } = process.getBuiltinModule("node:module");
  const { tray } = createRequire(`${app.getAppPath()}/`)("./desktop/main.ts") as { tray: Electron.Tray };
  console.log(tray.getBounds(), screen.getPrimaryDisplay().bounds);
  setTimeout(() => tray.emit("right-click"));
});
await sleep(2000);
await picture("menu");
demo.kill();
process.exit();
