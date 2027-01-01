// The app in a window of its own, with the server in the same process
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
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
  type Rectangle,
  session,
  shell,
  systemPreferences,
  Tray,
} from "electron";
import { homeDirectory } from "../server/config.ts";
import { UserError } from "../server/errors.ts";
import type { Host } from "../server/host.ts";
import { serveApp } from "../server/serve.ts";
import { locales, pickLanguage } from "../shared/locales/index.ts";
import { explain } from "../shared/problems.ts";
import { stayAwakeDuring } from "./awake.ts";
import { writeEntries } from "./entries.ts";
import { useShellPath } from "./environment.ts";
import { barsPicture, picture } from "./picture.ts";
import { Updates } from "./updates.ts";
import { hideViews, openViewWith, pictureOf, placeView } from "./view.ts";

const NAME = "tsukibito";
const MAC = process.platform === "darwin";
const WINDOWS = process.platform === "win32";
const LINUX = !MAC && !WINDOWS;
/** Links with other schemes could start any program. */
const LINKS = /^(https?|mailto|vscode):/;

const home = homeDirectory();
/** What asks a running app to end, for the scripts that install it */
const quits = process.argv.includes("--quit");
const systemLanguage = () => pickLanguage(app.getPreferredSystemLanguages());
const texts = () => locales[host?.config.language ?? systemLanguage()].desktop;

let host: Host | undefined;
let window: BrowserWindow;
export let tray: Tray | undefined;
/** What the icon shows on Linux */
export let trayMenu: Menu | undefined;
/** Whether everything is ready for the end, or the computer is shutting down and doesn't wait */
let ending = false;

app.setPath("userData", join(home, "window"));
app.setAppUserModelId(NAME);
if (LINUX) app.setDesktopName(NAME);
if (app.requestSingleInstanceLock() && !quits) {
  app.on("second-instance", (_, args) => (args.includes("--quit") ? void quit() : show()));
  app.whenReady().then(start).catch(fail);
} else {
  app.quit();
}

async function start(): Promise<void> {
  if (!WINDOWS) useShellPath();
  const variables = join(home, ".env");
  if (existsSync(variables)) process.loadEnvFile(variables);
  const { experts, models } = JSON.parse(readFileSync(join(app.getAppPath(), "package.json"), "utf8"));
  if (experts) process.env.TSUKIBITO_EXPERTS ??= experts;
  if (models) process.env.TSUKIBITO_MODELS ??= models;

  const { host: started, address } = await serveApp(home, openViewWith(() => texts()));
  host = started;
  if (app.isPackaged) integrate(started.config.startAtLogin);
  window = createWindow(address);
  tray = createTray(started);
  // An agent that can't start is at no work.
  const isAtWork = () => started.agent.then((agent) => agent.isAtWork, () => false);
  stayAwakeDuring(isAtWork, () => started.config.keepAwake);

  app.on("activate", show);
  app.on("before-quit", (event) => {
    if (ending) return;
    event.preventDefault();
    void quit();
  });
  powerMonitor.on("shutdown", () => (ending = true));
  ipcMain.on("show", show);
  ipcMain.on("focus", () => window.webContents.focus());
  ipcMain.on("place", (_, id: string, bounds: Rectangle | null) => {
    placeView(window, id, bounds && zoomed(bounds, window.webContents.zoomFactor));
  });
  ipcMain.handle("still", (_, id: string) => pictureOf(id));
  ipcMain.handle("toPdf", () => window.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true }));

  await window.loadURL(address);
  const atLogin = process.argv.includes("--hidden") || app.getLoginItemSettings().wasOpenedAtLogin;
  if (!atLogin) show();
}

/** Closing the window only hides it, so that the work of the experts and their notifications go on. */
function createWindow(address: string): BrowserWindow {
  // Would fetch dictionaries from Google.
  session.defaultSession.setSpellCheckerLanguages([]);
  // Electron allows its pages everything. On a Mac the user decides about the microphone, but unless the
  // app asks, there is only silence.
  session.defaultSession.setPermissionRequestHandler((_, permission, answer) => {
    if (!MAC || permission !== "media") return answer(true);
    systemPreferences.askForMediaAccess("microphone").then(answer, () => answer(false));
  });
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
  created.on("close", (event) => {
    if (ending) return;
    event.preventDefault();
    created.hide();
  });

  const { webContents } = created;
  // The page asks before it is closed, but Electron can only refuse without asking.
  webContents.on("will-prevent-unload", (event) => event.preventDefault());
  webContents.on("did-navigate", hideViews);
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

/** Where something of the page is in the window */
function zoomed({ x, y, width, height }: Rectangle, factor: number): Rectangle {
  const [left, top, right, bottom] = [x, y, x + width, y + height].map((value) => Math.round(value * factor));
  return { x: left!, y: top!, width: right! - left!, height: bottom! - top! };
}

/** The icon in the notification area, or in the menu bar of a Mac */
function createTray(host: Host): Tray {
  const image = nativeImage.createFromBuffer(MAC ? barsPicture(32) : picture(32), { scaleFactor: 2 });
  image.setTemplateImage(MAC);
  const created = new Tray(image);
  created.setToolTip(NAME);
  const updates = new Updates(home, () => texts(), () => LINUX && setMenu());
  const menu = () => {
    const { open, update, updating, quit: end } = texts();
    const { available: version, installing } = updates;
    const items: MenuItemConstructorOptions[] = [
      { label: open, click: show },
      {
        label: installing ? updating : update(version ?? ""),
        visible: version !== null,
        enabled: !installing,
        click: () => updates.install(),
      },
      { type: "separator" },
      { label: end, click: () => void quit() },
    ];
    return Menu.buildFromTemplate(items);
  };
  // On Linux, the desktop opens the menu, so it has to know every change beforehand.
  const setMenu = () => created.setContextMenu((trayMenu = menu()));
  if (LINUX) {
    setMenu();
    host.onLanguageChange = setMenu;
  }
  const openMenu = () => created.popUpContextMenu(menu());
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

/** Doesn't ask, because work that is in progress goes on at the next start. */
async function quit(): Promise<void> {
  await host?.stop();
  // Otherwise Windows shows the icon until the pointer touches it.
  tray?.destroy();
  ending = true;
  app.quit();
}

/** Makes the system know the app: at login and, for notifications, in the start menu or the list of apps. */
function integrate(openAtLogin: boolean): void {
  if (LINUX) {
    const data = process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
    return writeEntries({ program: process.execPath, data, config: app.getPath("appData"), openAtLogin });
  }
  app.setLoginItemSettings({ openAtLogin, args: ["--hidden"] });
  if (MAC) return;
  const link = join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", `${NAME}.lnk`);
  shell.writeShortcutLink(link, { target: process.execPath, appUserModelId: NAME });
}

function fail(error: Error): void {
  // The window stops loading its page when the app ends.
  if (ending) return;
  const reason = error instanceof UserError ? explain(locales[systemLanguage()], error.problem) : error.message;
  dialog.showErrorBox(NAME, reason);
  app.quit();
}
