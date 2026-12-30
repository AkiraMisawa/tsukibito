// What makes the desktops of Linux know the app: a file for their lists of apps, and one for the login.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { locales } from "../shared/locales/index.ts";

type Places = {
  /** The program of the app. Its picture is beside it */
  program: string;
  /** The user's folders for data and settings of programs */
  data: string;
  config: string;
  openAtLogin: boolean;
};

export function writeEntries({ program, data, config, openAtLogin }: Places): void {
  const start = quote(program);
  const quit = Object.entries(locales).map(([language, { desktop }]) => `Name[${language}]=${desktop.quit}`);
  const app = [
    "[Desktop Entry]",
    "Type=Application",
    "Name=tsukibito",
    `Icon=${escape(join(dirname(program), "tsukibito.png"))}`,
    // Hides the entry when the user has deleted the app.
    `TryExec=${escape(program)}`,
  ];
  const entry = [
    ...app,
    `Exec=${start}`,
    "Categories=Office;",
    // Some desktops, such as GNOME without extensions, show no icon that could end the app.
    "Actions=quit;",
    "",
    "[Desktop Action quit]",
    `Name=${locales.en.desktop.quit}`,
    ...quit,
    `Exec=${start} --quit`,
  ];
  write(join(data, "applications", "tsukibito.desktop"), entry);

  const atLogin = join(config, "autostart", "tsukibito.desktop");
  if (openAtLogin) write(atLogin, [...app, `Exec=${start} --hidden`]);
  else rmSync(atLogin, { force: true });
}

function write(path: string, lines: string[]): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${lines.join("\n")}\n`);
}

/** The standard asks to quote a path for the command first, and then to escape it like any other text. */
const quote = (path: string) => escape(`"${path.replace(/["`$\\]/g, "\\$&")}"`).replaceAll("%", "%%");
const escape = (text: string) => text.replaceAll("\\", "\\\\");
