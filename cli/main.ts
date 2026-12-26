// The commands for the app as a program in the background: npm run <command>
import { homeDirectory } from "../server/config.ts";
import { App, root } from "./app.ts";
import { iconsFor } from "./icons.ts";
import { update } from "./update.ts";
import { openFile, openWindow } from "./window.ts";

const app = new App(homeDirectory());
const icons = iconsFor(process.platform);

const commands: Record<string, () => Promise<string | void>> = {
  async setup() {
    await app.stop();
    icons?.create(icons.places(app.home));
    await commands.open!();
    if (!icons) return "tsukibito is running. Icons are only for Windows and macOS.";
    return "tsukibito is running. It has an icon now and starts at login.";
  },
  async open() {
    await app.start();
    await openWindow(app.address, app.config.browser);
  },
  start: () => app.start(),
  async stop() {
    return (await app.stop()) ? "tsukibito has stopped." : "tsukibito was not running.";
  },
  async update() {
    const updated = await update(app, root);
    return updated ? "Updated. Reload the windows that are open." : "This is the latest version.";
  },
  async remove() {
    await app.stop();
    icons?.remove(icons.places(app.home));
    return `The icon is gone and tsukibito no longer starts at login. Your data is still in ${app.home}`;
  },
};

const [name = "", option] = process.argv.slice(2);
try {
  if (!(name in commands)) throw new Error(`Usage: npm run ${Object.keys(commands).join(" | ")}`);
  const text = await commands[name]!();
  if (text) console.log(text);
} catch (error) {
  const { message } = error as Error;
  console.error(message);
  process.exitCode = 1;
  if (option === "--icon") {
    app.writeLog(message);
    await openFile(app.logPath);
  }
}
