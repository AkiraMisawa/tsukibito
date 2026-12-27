// Temporary: pictures of the installed app on real systems, with invented data
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { launch } from "../test/electron.ts";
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
await size(1100, 700); await sleep(2500);
const page = await electron.firstWindow();
const accelerators = await electron.evaluate(({ Menu }) => {
  const list = (items: Electron.MenuItem[], path = ""): string[] => items.flatMap((item) => [
    ...(item.accelerator || item.getDefaultRoleAccelerator?.() ? [`${path}${item.label || item.role} = ${item.accelerator ?? item.getDefaultRoleAccelerator()}`] : []),
    ...(item.submenu ? list(item.submenu.items, `${path}${item.label || item.role} > `) : []),
  ]);
  return list(Menu.getApplicationMenu()?.items ?? []);
});
console.log("MENU", JSON.stringify(accelerators, null, 1));
// Real keys of the system, not events made in the page
const VK: Record<string, number> = { mod: 0x11, "1": 0x31, "2": 0x32, "3": 0x33, "5": 0x35, b: 0x42 };
const SCAN: Record<string, number> = { mod: 0x1d, "1": 2, "2": 3, "3": 4, "5": 6, b: 0x30 };
let scan = false;
const CODE: Record<string, number> = { "1": 18, "2": 19, "3": 20, "5": 23, b: 11 };
const osa = (script: string) => { const { stdout, stderr } = spawnSync("osascript", ["-e", `tell application "System Events"\n${script}\nend tell`], { encoding: "utf8", timeout: 15_000 }); if (stderr) console.log("osascript:", stderr.trim(), stdout.trim()); };
const down = (key: string) => `[W.U]::keybd_event(${VK[key]},${scan ? SCAN[key] : 0},0,[UIntPtr]::Zero);`;
const up = (key: string) => `[W.U]::keybd_event(${VK[key]},${scan ? SCAN[key] : 0},2,[UIntPtr]::Zero);`;
const press = (key: string) => WINDOWS ? input(`${down("mod")} ${down(key)} Start-Sleep -Milliseconds 40; ${up(key)} ${up("mod")}`) : osa(`key code ${CODE[key]} using command down`);
const state = () => page.evaluate(() => ({ hash: location.hash, focus: document.hasFocus(), active: document.activeElement?.tagName, scroll: devicePixelRatio, roster: (() => { const nav = document.querySelector("nav, aside"); const box = nav?.getBoundingClientRect(); return box ? [Math.round(box.left), Math.round(box.width), getComputedStyle(nav!).visibility] : null; })(), closed: JSON.stringify({ ...localStorage }) }));
const windows = () => electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => [w.isVisible(), w.isMinimized(), w.isFocused()]));
const report = async (name: string) => { await sleep(900); console.log("KEY", name, JSON.stringify(await state()), JSON.stringify(await windows())); };
await page.evaluate(() => addEventListener("keydown", (e) => ((globalThis as any).last = [e.key, e.code, e.ctrlKey]), true));
const last = async () => console.log("KEY event", JSON.stringify(await page.evaluate(() => (globalThis as any).last)));
await report("start");
press("2"); await report("2 without a scan code"); await last();
scan = true;
press("1"); await report("1 with a scan code"); await last();
for (const key of ["2", "3", "5", "1"]) { press(key); await report(key); }
await page.locator("textarea").first().click();
await page.keyboard.type("Half a message");
press("2"); await report("2 while typing");
press("1"); await report("1 back");
press("b"); await report("b closes"); await picture("closed");
press("b"); await report("b opens");
if (WINDOWS) input(`${down("mod")} Start-Sleep -Milliseconds 400`); else osa("key down command");
await sleep(1200); await picture("numbers");
if (WINDOWS) input(up("mod")); else osa("key up command");
await report("released");
press("b"); await report("b closes before the restart");
await electron.evaluate(({ app }) => { setTimeout(() => app.quit()); }).catch(() => {});
await sleep(5000);
electron = await launch(home, options);
await sleep(3000);
console.log("KEY after a restart", JSON.stringify(await (await electron.firstWindow()).evaluate(() => JSON.stringify({ ...localStorage }))));
await size(1100, 700); await sleep(1500); await picture("restart");
demo.kill();
process.exit();
