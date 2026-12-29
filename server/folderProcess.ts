// Looks for files in a process of its own. See `Folders` for why.
import { access, glob, stat } from "node:fs/promises";
import { join } from "node:path";
import { toProblem, UserError } from "./errors.ts";
import { splitPath, type FolderAnswer, type FolderOrder, type Stamps } from "./folders.ts";

const MAX_FILES = 5000;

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

process.on("message", async ({ id, path }: FolderOrder) => {
  const answer = (rest: Omit<FolderAnswer, "id">) => process.send!({ id, ...rest });
  try {
    answer({ files: await listFiles(path) });
  } catch (error) {
    answer({ problem: toProblem(error) });
  }
});
process.on("disconnect", () => process.exit());
