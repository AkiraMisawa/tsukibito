import { existsSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, sep } from "node:path";
import type { View } from "./ownSandbox.ts";
import { isInside, realPath, routeBetween } from "./permissions.ts";

/** Where an expert changes code, and what its commands may see */
export type Workspace = {
  /** The only folder in which commands can write */
  directory: string;
  /** Other folders that they can read */
  readable: string[];
  /** Folders that were opened to them later: those of programs, found by programs.ts, and what the user has allowed */
  opened: string[];
  /** The sites that the user lets them reach. Only for an engine that doesn't ask about each connection */
  sites: string[];
  /** Folders that they can't read, except for the ones above */
  hidden: string[];
  /** Those that the user has closed, whatever else opens them */
  closed: string[];
};

/** Names of variables that hold keys and sign-ins, which are none of a command's business */
export function secretVariables(env: NodeJS.ProcessEnv = process.env): string[] {
  const secret = /(^|_)(TOKEN|SECRET|PASS|PASSWORD|PASSWD|PAT|CREDENTIALS?)(_|$)|KEY$/i;
  return Object.keys(env).filter((name) => secret.test(name));
}

/**
 * The folders of PATH. A sandbox can't follow links that are in a folder it hides, such as those of
 * Nix in the home folder of the user, so there are none in them.
 */
export function searchPath(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.PATH ?? "").split(delimiter).filter(isAbsolute).map(withoutLinks);
}

export function withoutLinks(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path; // It doesn't exist.
  }
}

/** What is left of a file or folder without some parts. A sandbox opens a folder only as a whole. */
export function without(parts: string[], path: string): string[] {
  // Following the links takes the longest, and a home folder can hold hundreds of files.
  return left(parts.flatMap((part) => realPath(part) ?? []), path);
}

/** `above` are the folders on the way, without links. */
function left(parts: string[], path: string, above: string[] = []): string[] {
  const place = existsSync(path) ? realPath(path) : null;
  if (place === null || parts.some((part) => routeBetween(part, place) !== null)) return [];
  if (parts.every((part) => routeBetween(place, part) === null)) return [path];
  // A link can lead back to a folder that it is in. Windows has such links in every home folder.
  if (above.includes(place)) return [];
  return namesIn(path).flatMap((name) => left(parts, join(path, name), [...above, place]));
}

/** None for a folder that the user may not list. Windows has a few in every home folder. */
function namesIn(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

/** What can be read of the home folder of the user if it isn't hidden as a whole */
export function openHome({ hidden, closed }: Pick<Workspace, "hidden" | "closed">): string[] {
  const home = homedir();
  return hidden.includes(home) ? [] : without([...hidden, ...closed], home);
}

/** What a program in the sandbox of the app sees, the same as commands do, see ownSandbox.ts */
export function whatCommandsSee({ readable, opened, hidden, closed }: Workspace): View {
  const usual = programFolders().flatMap((folder) => without(closed, folder));
  return { hidden: [...hidden, ...closed], open: [...readable, ...opened, ...usual] };
}

/** Where many programs have a folder each in the home folder, which can hold settings and sign-ins, too */
export const SHARED_PLACES = [
  [],
  [".config"],
  [".local", "share"],
  [".local", "state"],
  ["Library"],
  ["Library", "Application Support"],
].map((parts) => parts.join(sep));

/** Variables that name a place for caches, with a folder for it. The usual one can be hidden. */
export const CACHES = {
  npm_config_cache: "npm",
  XDG_CACHE_HOME: "cache",
  PIP_CACHE_DIR: "pip",
  GOCACHE: "go-build",
  GOMODCACHE: "go-mod",
  NUGET_PACKAGES: "nuget",
  DOTNET_CLI_HOME: "dotnet",
};
/** With a new place for its cache, npm looks for a newer version of itself, and the user is asked about its site. */
const NO_UPDATES = ["npm_config_update_notifier", "false"] as const;

const { GOMODCACHE, NUGET_PACKAGES, ...rest } = CACHES;
/** Those for a sandbox without a network, where commands need the packages that are already in the home folder */
export const OFFLINE_CACHES = rest;

/**
 * A shell of an SDK runs this before each command. A sandbox closes the home folder of the user, where
 * npm and others have their caches. On macOS they fail then, and on Linux they start from nothing. The
 * shell also needs a PATH without links, and can't read the settings of the user. `inSandbox` is a
 * condition of the shell that holds only in the sandbox.
 */
export function beforeCommands(inSandbox: string, places: Partial<typeof CACHES> = CACHES): string {
  const path = searchPath().join(":").replaceAll("'", "'\\''");
  const caches = Object.entries(places).map(([name, folder]) => `${name}="$TMPDIR/${folder}"`);
  return `if ${inSandbox}; then
  export PATH='${path}':"$PATH"
  export ${[...caches, NO_UPDATES.join("=")].join(" ")}
fi
`;
}

/** The same for PowerShell */
export function beforeCommandsOfWindows(inSandbox: string, places: Partial<typeof CACHES> = CACHES): string {
  const path = searchPath().join(delimiter).replaceAll("'", "''");
  const caches = Object.entries(places).map(([name, folder]) => `  $env:${name} = Join-Path $env:TEMP '${folder}'\n`);
  return `if (${inSandbox}) {
  $env:Path = '${path}${delimiter}' + $env:Path
${caches.join("")}  $env:${NO_UPDATES[0]} = '${NO_UPDATES[1]}'
}
`;
}

/**
 * What programs need of the folders right in the home folder of the user, besides `bin`. The rest
 * of these folders can hold settings and sign-ins, as `.cargo/credentials.toml` or `.docker/config.json`.
 */
const NEEDED = [
  [".gitconfig"],
  [".config", "git"],
  [".local", "lib"],
  [".local", "share", "pipx"],
  [".local", "share", "uv", "python"],
  [".local", "share", "uv", "tools"],
  [".rustup"],
  [".volta", "tools"],
  // Packages that they have downloaded
  ["go", "pkg"],
  [".cargo", "registry"],
  [".m2", "repository"],
  [".nuget", "packages"],
];

/** Variables that name the folder of an installation, which programs elsewhere start */
const INSTALLATIONS = ["JAVA_HOME", "GOROOT", "DOTNET_ROOT"];

/** Where programs are elsewhere, for a sandbox that opens nothing by itself */
export function otherProgramFolders(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = withoutLinks(homedir());
  const named = INSTALLATIONS.flatMap((name) => env[name] ?? []).filter(isAbsolute).map(withoutLinks);
  const folders = searchPath(env).flatMap((folder) => {
    const parent = dirname(folder);
    // Its programs have their parts beside `bin`.
    return basename(folder) === "bin" && dirname(parent) !== parent ? [folder, parent] : folder;
  });
  // A folder that holds the home folder would open all of it.
  const isApart = (folder: string) => routeBetween(home, folder) === null && routeBetween(folder, home) === null;
  return [...new Set([...folders, ...named])].filter(isApart);
}

/** Where in the home folder of the user programs are, such as those of a version manager */
export function programFolders(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = withoutLinks(homedir());
  const folders = searchPath(env)
    .filter((folder) => isInside(folder, home))
    .map((folder) => {
      const parent = dirname(folder);
      const isInstallation = basename(folder) === "bin" && ![parent, dirname(parent)].includes(home);
      return isInstallation || basename(folder) === "shims" ? parent : folder;
    })
    // Some people have programs right in their home folder.
    .filter((folder) => !isInside(home, folder));
  return [...new Set(folders), ...NEEDED.map((parts) => join(home, ...parts))];
}
