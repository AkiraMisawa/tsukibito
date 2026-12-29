import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { isMissingFile } from "./errors.ts";

export function readIfExists(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
}

/**
 * Everything in a folder and in the folders below it. Unlike `readdirSync` with `recursive`, it
 * goes on if another program removes one of them in the meantime.
 */
export function pathsIn(directory: string): string[] {
  try {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? [path, ...pathsIn(path)] : path;
    });
  } catch (error) {
    // Windows gives another error for a folder that is just being removed.
    if (isMissingFile(error) || !existsSync(directory)) return [];
    throw error;
  }
}

export function writeJson(path: string, value: unknown): void {
  writeText(path, `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * Writes to another name first, so that a crash can't leave half a file behind. Others who use the
 * computer can't read a `secret` one.
 */
export function writeText(path: string, text: string, secret = false): void {
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, text, secret ? { mode: 0o600 } : {});
  renameSync(temporary, path);
}

/**
 * Deletes a folder. Windows refuses that while a program is still ending in it, so this tries again.
 * `rmSync` would hold up the app between its tries, and a Git that waits for its answer never ends.
 */
export function removeFolder(path: string): Promise<void> {
  return rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/** Makes a path absolute. It may start with ~ or be relative to `base`. */
export function resolvePath(path: string, base: string): string {
  return resolve(base, expandHome(path));
}

export function expandHome(path: string): string {
  return path.replace(/^~(?=$|[/\\])/, homedir());
}

/** Tries Shift_JIS after UTF-8, because Excel in Japanese writes CSV files in it. */
export function decodeText(bytes: Buffer): string | null {
  for (const encoding of ["utf-8", "shift_jis"]) {
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      if (!text.includes("\0")) return text;
    } catch {
      // Not in this encoding. Try the next one.
    }
  }
  return null;
}
