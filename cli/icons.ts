// The icon that opens the app, and what starts the app at login. Both run cli/main.ts.
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { root } from "./app.ts";
import { icns, ico } from "./picture.ts";

const NAME = "tsukibito";

/** The folders for icons, for what runs at login and for the data of the app */
type Places = { icons: string; login: string; home: string };

type Icons = {
  places: (home: string) => Places;
  create: (places: Places) => void;
  remove: (places: Places) => void;
};

const tool = join(root, "cli", "main.ts");

const windows: Icons = {
  places(home) {
    // Companies move these folders, so ask Windows.
    const script = "'Programs', 'Startup' | ForEach-Object { [Environment]::GetFolderPath($_) }";
    const [icons, login] = powershell(script).split(/\r?\n/);
    return { icons: icons!, login: login!, home };
  },
  create({ icons, login, home }) {
    const picture = join(home, "icon.ico");
    mkdirSync(home, { recursive: true });
    writeFileSync(picture, ico());
    const script = `
      $link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:LINK)
      $link.TargetPath = $env:PROGRAM
      $link.Arguments = $env:ARGUMENTS
      $link.IconLocation = $env:PICTURE
      $link.WindowStyle = 7 # Minimized, because a terminal appears for a moment
      $link.Save()`;
    for (const [folder, command] of [[icons, "open --icon"], [login, "start"]] as const) {
      powershell(script, {
        LINK: join(folder, `${NAME}.lnk`),
        PROGRAM: process.execPath,
        ARGUMENTS: `"${tool}" ${command}`,
        PICTURE: picture,
      });
    }
  },
  remove({ icons, login, home }) {
    for (const folder of [icons, login]) rmSync(join(folder, `${NAME}.lnk`), { force: true });
    rmSync(join(home, "icon.ico"), { force: true });
  },
};

// Homebrew puts each version of Node.js into a folder of its own, so let the PATH find the present one.
const node = ["/usr/bin/env", "node"];

const mac: Icons = {
  places: (home) => ({
    icons: join(homedir(), "Applications"),
    login: join(homedir(), "Library", "LaunchAgents"),
    home,
  }),
  create({ icons, login, home }) {
    const contents = join(icons, `${NAME}.app`, "Contents");
    for (const folder of [join(contents, "MacOS"), join(contents, "Resources"), login]) {
      mkdirSync(folder, { recursive: true });
    }
    // What starts without a terminal doesn't know the PATH of the user, which MCP servers need.
    const env = { PATH: process.env.PATH ?? "", TSUKIBITO_HOME: home };
    const settings = Object.entries(env).map(([name, value]) => `export ${name}=${quote(value)}`);
    const command = [...node, tool, "open", "--icon"].map(quote).join(" ");
    const program = join(contents, "MacOS", NAME);
    writeFileSync(program, ["#!/bin/sh", ...settings, `exec ${command}`, ""].join("\n"));
    chmodSync(program, 0o755);
    writeFileSync(join(contents, "Resources", "icon.icns"), icns());
    writeFileSync(
      join(contents, "Info.plist"),
      propertyList({
        CFBundleIdentifier: NAME,
        CFBundleName: NAME,
        CFBundleExecutable: NAME,
        CFBundleIconFile: "icon",
        CFBundlePackageType: "APPL",
      }),
    );
    writeFileSync(
      join(login, `${NAME}.plist`),
      propertyList({
        Label: NAME,
        ProgramArguments: [...node, tool, "start"],
        EnvironmentVariables: env,
        RunAtLoad: true,
      }),
    );
  },
  remove({ icons, login }) {
    rmSync(join(icons, `${NAME}.app`), { recursive: true, force: true });
    rmSync(join(login, `${NAME}.plist`), { force: true });
  },
};

/** null where the app can only be started from a terminal */
export function iconsFor(platform: NodeJS.Platform): Icons | null {
  if (platform === "win32") return windows;
  return platform === "darwin" ? mac : null;
}

/** Takes values as variables, so that nothing in them can be read as a command. */
function powershell(script: string, values: Record<string, string> = {}): string {
  const env = { ...process.env, ...values };
  const args = ["-NoProfile", "-NonInteractive", "-Command", `$ErrorActionPreference = 'Stop'; ${script}`];
  return execFileSync("powershell.exe", args, { env, encoding: "utf8", windowsHide: true }).trim();
}

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

type Value = string | boolean | string[] | { [key: string]: Value };

function propertyList(values: Value): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">${element(values)}</plist>
`;
}

function element(value: Value): string {
  if (typeof value === "boolean") return `<${value}/>`;
  if (typeof value === "string") return `<string>${escape(value)}</string>`;
  if (Array.isArray(value)) return `<array>${value.map(element).join("")}</array>`;
  const entries = Object.entries(value).map(([key, each]) => `<key>${key}</key>${element(each)}`);
  return `<dict>${entries.join("")}</dict>`;
}

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
