import { cpSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { _electron, type ElectronApplication } from "playwright-core";

/** The app and its built screen */
let folder = join(import.meta.dirname, "..");

/**
 * Makes a copy of the app with the screen that the tests have built, because dist/ may be missing or
 * change in the meantime.
 */
export function copySource(target: string, webRoot: string): void {
  for (const name of ["desktop", "server", "shared", "package.json"]) {
    cpSync(join(folder, name), join(target, name), { recursive: true });
  }
  cpSync(webRoot, join(target, "dist"), { recursive: true });
  symlinkSync(join(folder, "node_modules"), join(target, "node_modules"), "junction");
  folder = target;
}

const LINUX = process.platform === "linux";
/** Shows nothing on Linux, so that the tests need no display there. */
const WITHOUT_DISPLAY = [
  ...["--no-sandbox", "--ozone-platform=headless", "--disable-gpu"],
  ...["-r", join(import.meta.dirname, "without-display.cjs")],
];

/** What Electron takes to run the app from its source. The script `probe` runs before the app. */
export function sourceArgs(probe?: string): string[] {
  return [...(LINUX ? WITHOUT_DISPLAY : []), ...(probe ? ["-r", probe] : []), folder];
}

type LaunchOptions = { env?: NodeJS.ProcessEnv; args?: string[] } & (
  | { probe?: string }
  | { program: string }
);

/** Starts the app in its own window, from the source unless a program is given. That one keeps its sandbox. */
export async function launch(home: string, { env, args = [], ...from }: LaunchOptions = {}) {
  const electron = await _electron.launch({
    ...("program" in from
      ? { executablePath: from.program, args, chromiumSandbox: true }
      : { args: [...sourceArgs(from.probe), ...args] }),
    env: { ...process.env, TSUKIBITO_HOME: home, ...env } as Record<string, string>,
  });
  let errors = "";
  electron.process().stderr!.on("data", (text) => (errors += text));
  // The app has set up everything else when it loads the page.
  await electron.firstWindow().then(
    (window) => window.waitForURL("http://**"),
    ({ message }) => {
      throw new Error(`${message}\n${errors}`);
    },
  );
  // The screen that Linux pretends to have is as small as a pixel, and so is the window at first.
  await electron.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]!.setBounds({ width: 1280, height: 860 }),
  );
  return electron;
}

/** Lists the menu of the icon in the notification area, and clicks one of its items if named. */
export function iconMenu(electron: ElectronApplication, click?: string): Promise<string[]> {
  return electron.evaluate(({ app }, { click, LINUX }) => {
    // Nobody can click on the icon from here, so pretend to.
    const { createRequire } = process.getBuiltinModule("node:module");
    const main = createRequire(`${app.getAppPath()}/`)("./desktop/main.ts");
    const { tray, trayMenu } = main as { tray: Electron.Tray; trayMenu?: Electron.Menu };
    // Linux has got the menu before anybody clicks.
    let items = trayMenu?.items ?? [];
    tray.popUpContextMenu = (menu) => (items = menu!.items);
    if (!LINUX) tray.emit("right-click");
    // Later, because the app may end before it could answer.
    setTimeout(() => items.find(({ label }) => label === click)?.click());
    return items.filter(({ visible, type }) => visible && type === "normal").map(({ label }) => label);
  }, { click, LINUX });
}
