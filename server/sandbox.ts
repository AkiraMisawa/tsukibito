import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { isInside } from "./permissions.ts";

/** Where an expert changes code, and what its commands may see */
export type Workspace = {
  /** The only folder in which commands can write */
  directory: string;
  /** Other folders that they can read */
  readable: string[];
  /** Folders of programs that they can read, besides the usual ones. Found by programs.ts */
  programs: string[];
  /** Folders that they can't read, except for the ones above */
  hidden: string[];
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
  ["go", "pkg"],
];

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
