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
