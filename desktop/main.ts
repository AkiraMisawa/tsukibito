// The app in a window of its own, with the server in the same process
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  nativeImage,
  powerMonitor,
  session,
  shell,
  Tray,
} from "electron";
import { homeDirectory } from "../server/config.ts";
import { UserError } from "../server/errors.ts";
import type { Host } from "../server/host.ts";
import { serveApp } from "../server/serve.ts";
import { locales, pickLanguage } from "../shared/locales/index.ts";
import { explain } from "../shared/problems.ts";
import { useShellPath } from "./environment.ts";
import { barsPicture, picture } from "./picture.ts";
import { Updates } from "./updates.ts";

const NAME = "tsukibito";
const MAC = process.platform === "darwin";
/** Links with other schemes could start any program. */
const LINKS = /^(https?|mailto|vscode):/;

const T = Date.now(); const log = (what: string) => appendFileSync(process.env.TRACE ?? join(homeDirectory(), "trace.log"), `${process.pid} ${Date.now() - T} ${what}\n`);
mkdirSync(homeDirectory(), { recursive: true });
setInterval(() => log("alive"), 1000);
for (const name of ["before-quit", "will-quit", "quit", "second-instance"]) app.on(name as "quit", () => log(name));
process.on("exit", () => log("process exit"));
const home = homeDirectory();
/** What asks a running app to end, for the scripts that install it */
const quits = process.argv.includes("--quit");
const systemLanguage = () => pickLanguage(app.getPreferredSystemLanguages());
const texts = () => locales[host?.config.language ?? systemLanguage()].desktop;

let host: Host | undefined;
let window: BrowserWindow;
export let tray: Tray | undefined;
/** Whether the app may end now without asking, also because the computer is shutting down */
let ending = false;
let loaded: Promise<void> | undefined;

app.setPath("userData", join(home, "window"));
app.setAppUserModelId(NAME);
const lock = app.requestSingleInstanceLock(); log(`lock ${lock} ${process.argv.join(' ')}`);
if (lock && !quits) {
  app.on("second-instance", (_, args) => (args.includes("--quit") ? void quit() : show()));
  app.whenReady().then(start).catch(fail);
} else {
  app.quit();
}

async function start(): Promise<void> {
  log("before if ");
  if (MAC) useShellPath();
  log("after if ");
  const variables = join(home, ".env");
  if (existsSync(variables)) process.loadEnvFile(variables);

  log("before const { host: started, address } = await");
  const { host: started, address } = await serveApp(home);
  log("after const { host: started, address } = await");
  host = started;
  log("before if ");
  if (app.isPackaged) integrate(started.config.startAtLogin);
  log("after if ");
  log("before window = createWindow");
  window = createWindow(address);
  log("after window = createWindow");
  log("before tray = createTray");
  tray = createTray(new Updates(home, () => texts()));
  log("after tray = createTray");

  app.on("activate", show);
  app.on("before-quit", (event) => {
    if (ending) return;
    event.preventDefault();
    void quit();
  });
  powerMonitor.on("shutdown", () => (ending = true));
  ipcMain.on("show", show);

  log("before await window.loadURL");
  loaded = window.loadURL(address);
  await loaded;
  log("after await window.loadURL");
  const atLogin = process.argv.includes("--hidden") || app.getLoginItemSettings().wasOpenedAtLogin;
  if (!atLogin) show();
}

/** Closing the window only hides it, so that the work of the experts and their notifications go on. */
function createWindow(address: string): BrowserWindow {
  // Would fetch dictionaries from Google.
  session.defaultSession.setSpellCheckerLanguages([]);
  const created = new BrowserWindow({
    name: "main",
    windowStatePersistence: true,
    show: false,
    width: 1280,
    height: 860,
    autoHideMenuBar: true,
    icon: MAC ? undefined : nativeImage.createFromBuffer(picture(256)),
    webPreferences: {
      preload: join(import.meta.dirname, "preload.cjs"),
      // A hidden page has to notice when an expert has a question.
      backgroundThrottling: false,
    },
  });
  created.on("closed", () => log("closed"));
  created.on("close", (event) => {
    log("close");
    if (ending) return;
    event.preventDefault();
    created.hide();
  });

  const { webContents } = created;
  // The page asks before it is closed, but Electron can only refuse without asking.
  webContents.on("will-prevent-unload", (event) => event.preventDefault());
  webContents.setWindowOpenHandler(({ url }) => {
    openLink(url);
    return { action: "deny" };
  });
  webContents.on("will-navigate", (event) => {
    if (new URL(event.url).origin === address) return;
    event.preventDefault();
    openLink(event.url);
  });
  webContents.on("context-menu", (_, { isEditable, selectionText, x, y }) => {
    const { cut, copy, paste } = texts();
    const items: MenuItemConstructorOptions[] = [
      { role: "cut", label: cut, visible: isEditable, enabled: selectionText !== "" },
      { role: "copy", label: copy, enabled: selectionText !== "" },
      { role: "paste", label: paste, visible: isEditable },
    ];
    if (isEditable || selectionText) Menu.buildFromTemplate(items).popup({ window: created, x, y });
  });
  return created;
}

/** The icon in the notification area of Windows or in the menu bar of a Mac */
function createTray(updates: Updates): Tray {
  const image = nativeImage.createFromBuffer(MAC ? barsPicture(32) : picture(32), { scaleFactor: 2 });
  image.setTemplateImage(MAC);
  const created = new Tray(image);
  created.setToolTip(NAME);
  const openMenu = () => {
    const { open, update, quit: end } = texts();
    const version = updates.available;
    const items: MenuItemConstructorOptions[] = [
      { label: open, click: show },
      { label: update(version ?? ""), visible: version !== null, click: () => updates.install() },
      { type: "separator" },
      { label: end, click: () => void quit() },
    ];
    created.popUpContextMenu(Menu.buildFromTemplate(items));
  };
  created.on("right-click", openMenu);
  created.on("click", MAC ? openMenu : show);
  return created;
}

function show(): void {
  window?.show();
}

function openLink(url: string): void {
  if (LINKS.test(url)) void shell.openExternal(url);
}

/** Ends the app, unless the user wants to wait for a reply that is in progress. */
async function quit(): Promise<void> {
  log("asked to quit");
  if (await host?.isBusy()) {
    const { quitWhileBusy, quitAnyway, cancel } = texts();
    const buttons = [quitAnyway, cancel];
    // Without a window, a Mac would stop the server for as long as the question is there.
    show();
    const { response } = await dialog.showMessageBox(window, { message: quitWhileBusy, buttons, cancelId: 1 });
    if (response === 1) return;
  }
  log("before await host?.stop");
  await host?.stop();
  log("after await host?.stop");
  // Otherwise Windows shows the icon until the pointer touches it.
  log("before tray?.destroy");
  tray?.destroy();
  log("after tray?.destroy");
  ending = true;
  log("quit called");
  const variant = process.env.VARIANT;
  if (variant === "destroy") window.destroy();
  if (variant === "stop") window.webContents.stop();
  if (variant === "loaded") await loaded;
  if (variant === "later") await new Promise((done) => setTimeout(done, 50));
  app.quit();
  log("quit returned");
}

/** Makes Windows and macOS know the app: at login and, for notifications, in the start menu. */
function integrate(openAtLogin: boolean): void {
  log("before app.setLoginItemSettings");
  app.setLoginItemSettings({ openAtLogin, args: ["--hidden"] });
  log("after app.setLoginItemSettings");
  if (process.platform !== "win32") return;
  const link = join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", `${NAME}.lnk`);
  log("before shell.writeShortcutLink");
  shell.writeShortcutLink(link, { target: process.execPath, appUserModelId: NAME });
  log("after shell.writeShortcutLink");
}

function fail(error: Error): void {
  const reason = error instanceof UserError ? explain(locales[systemLanguage()], error.problem) : error.message;
  dialog.showErrorBox(NAME, reason);
  app.quit();
}
