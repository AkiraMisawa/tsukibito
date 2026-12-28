import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Role } from "../engine.ts";
import { isInside } from "../permissions.ts";

/**
 * Makes the folder for a file that an expert is about to create. Without it, the SDK refuses before
 * it asks the user, and an expert has no tool to make one.
 */
export function makeFolderFor(input: unknown, { directory, writable }: Role): void {
  const { path } = input as { path?: unknown };
  if (directory === null || typeof path !== "string") return;
  const folder = dirname(resolve(directory, path));
  if (!writable.some((name) => isInside(folder, join(directory, name)))) return;
  mkdirSync(folder, { recursive: true });
}
