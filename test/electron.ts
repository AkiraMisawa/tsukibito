import { join } from "node:path";
import { _electron, type ElectronApplication } from "playwright-core";

const root = join(import.meta.dirname, "..");
// Shows nothing on Linux, so that the tests need no display there.
const LINUX = ["--no-sandbox", "--ozone-platform=headless"];

/** Starts the app in its own window, from the source or from where it is installed. */
export function launch(home: string, env: NodeJS.ProcessEnv = {}, program?: string): Promise<ElectronApplication> {
  return _electron.launch({
    executablePath: program,
    args: [...(process.platform === "linux" ? LINUX : []), ...(program ? [] : [root])],
    env: { ...process.env, TSUKIBITO_HOME: home, ...env } as Record<string, string>,
  });
}

/** Lists the menu of the icon in the notification area, and clicks one of its items if named. */
export function iconMenu(electron: ElectronApplication, click?: string): Promise<string[]> {
  return electron.evaluate(({ app }, click) => {
    // Nobody can click on the icon from here, so pretend to.
    const { createRequire } = process.getBuiltinModule("node:module");
    const { tray } = createRequire(`${app.getAppPath()}/`)("./desktop/main.ts") as { tray: Electron.Tray };
    let items: Electron.MenuItem[] = [];
    tray.popUpContextMenu = (menu) => (items = menu!.items);
    tray.emit("right-click");
    // Later, because the app may end before it could answer.
    setTimeout(() => items.find(({ label }) => label === click)?.click());
    return items.filter(({ visible, type }) => visible && type === "normal").map(({ label }) => label);
  }, click);
}
