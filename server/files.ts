import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { isMissingFile } from "./errors.ts";

export function readIfExists(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
}

/** Writes to another name first, so that a crash can't leave half a file behind. */
export function writeJson(path: string, value: unknown): void {
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}

/** Makes a path absolute. It may start with ~ or be relative to `base`. */
export function resolvePath(path: string, base: string): string {
  return resolve(base, path.replace(/^~(?=$|[/\\])/, homedir()));
}
