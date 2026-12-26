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

function withoutLinks(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path; // It doesn't exist.
  }
}

/** Folders in the home folder of the user where programs are, such as those of a version manager */
export function programFolders(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = withoutLinks(homedir());
  const folders = searchPath(env)
    .filter((folder) => isInside(folder, home))
    .map((folder) => (/^(bin|shims)$/.test(basename(folder)) ? dirname(folder) : folder))
    // Some people have programs right in their home folder.
    .filter((folder) => !isInside(home, folder));
  return [...new Set(folders), join(home, ".gitconfig"), join(home, ".config", "git")];
}
