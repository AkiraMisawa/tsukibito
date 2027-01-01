import { readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isMissingFile, UserError } from "./errors.ts";

/** No folder, and nothing that Windows refuses */
const NAME = /^[^.\\/:*?"<>|\p{Cc}][^\\/:*?"<>|\p{Cc}]*$/u;

/**
 * Puts a file into the folder where the user hands things over, and returns where it is, or null if
 * there is one of this name and it must not be replaced. Only the user does that, never a model.
 */
export async function handOver(
  folder: string,
  name: string,
  bytes: Uint8Array,
  replace: boolean,
): Promise<string | null> {
  if (!NAME.test(name)) throw new UserError("bad-request");
  if (!(await look(folder))?.isDirectory()) throw new UserError("hand-over-folder-missing", folder);
  const path = join(folder, name);
  if (!replace && (await look(path))) return null;
  // Others may be reading the folder, and must not find half a file.
  const temporary = join(folder, `.${name}.tmp`);
  try {
    await writeFile(temporary, bytes);
    await rename(temporary, path);
  } catch (error) {
    throw new UserError("hand-over-failed", (error as Error).message);
  } finally {
    await rm(temporary, { force: true });
  }
  return path;
}

/** Without it, a plain file would look like the real one, so that nobody gets any. */
export async function readTemplate(path: string): Promise<Uint8Array<ArrayBuffer>> {
  try {
    return new Uint8Array(await readFile(path));
  } catch {
    throw new UserError("template-missing", path);
  }
}

async function look(path: string) {
  try {
    return await stat(path);
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw new UserError("hand-over-failed", (error as Error).message);
  }
}
