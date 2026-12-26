import { homedir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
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

/** Folders in the home folder of the user where programs are, such as those of a version manager */
export function programFolders(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = homedir();
  const folders = (env.PATH ?? "")
    .split(delimiter)
    .filter((folder) => folder && isInside(folder, home))
    .map((folder) => (/^(bin|shims)$/.test(basename(folder)) ? dirname(folder) : folder))
    // Some people have programs right in their home folder.
    .filter((folder) => !isInside(home, folder));
  return [...new Set(folders), join(home, ".gitconfig"), join(home, ".config", "git")];
}
