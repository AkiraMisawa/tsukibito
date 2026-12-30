// Looks for files in a process of its own. See `Folders` for why.
import { access, glob, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { GivenEntry } from "../shared/projects.ts";
import { toProblem, UserError } from "./errors.ts";
import { splitPath, type FolderAnswer, type FolderOrder, type Look, type Stamps } from "./folders.ts";

const MAX_FILES = 5000;
/** What the screen shows of a folder */
const MAX_ENTRIES = 500;

async function listFiles(path: string): Promise<Stamps> {
  const { folder, pattern } = splitPath(path);
  // Without this, a mistake in the path would look like a file that hasn't come yet.
  await access(folder).catch(() => {
    throw new UserError("trigger-folder-missing", folder);
  });
  const paths: string[] = [];
  for await (const name of glob(pattern, { cwd: folder })) {
    if (paths.push(join(folder, name)) > MAX_FILES) {
      throw new UserError("trigger-too-many-files", String(MAX_FILES));
    }
  }

  const stamps = await Promise.all(
    paths.map(async (path) => {
      // It may have been deleted in the meantime.
      const found = await stat(path).catch(() => null);
      return found?.isFile() ? [[path, `${found.size}/${found.mtimeMs}`] as const] : [];
    }),
  );
  return Object.fromEntries(stamps.flat());
}

async function look(path: string, inside: boolean): Promise<Look | null> {
  const found = await stat(path).catch(() => null);
  if (found?.isFile()) return { kind: "file", size: found.size, modifiedAt: found.mtime.toISOString() };
  if (!found?.isDirectory()) return null;
  return { kind: "folder", ...(inside ? await listEntries(path) : { entries: [], more: 0 }) };
}

/** Folders first, then the newest */
async function listEntries(folder: string): Promise<{ entries: GivenEntry[]; more: number }> {
  const names = (await readdir(folder)).filter((name) => !name.startsWith("."));
  // Files of a batch have the day in their names, so the last ones are the newest.
  const looked = names.sort().slice(-MAX_FILES).map(async (name): Promise<GivenEntry[]> => {
    const path = join(folder, name);
    const found = await stat(path).catch(() => null);
    if (!found) return [];
    const isFolder = found.isDirectory();
    return [{ name, path, isFolder, size: isFolder ? 0 : found.size, modifiedAt: found.mtime.toISOString() }];
  });
  const all = (await Promise.all(looked)).flat();
  all.sort((a, b) => Number(b.isFolder) - Number(a.isFolder) || b.modifiedAt.localeCompare(a.modifiedAt));
  const entries = all.slice(0, MAX_ENTRIES);
  return { entries, more: names.length - entries.length };
}

process.on("message", async ({ id, path, look: how }: FolderOrder) => {
  const answer = (rest: Omit<FolderAnswer, "id">) => process.send!({ id, ...rest });
  try {
    answer(how ? { found: await look(path, how.inside) } : { files: await listFiles(path) });
  } catch (error) {
    answer({ problem: toProblem(error) });
  }
});
process.on("disconnect", () => process.exit());
