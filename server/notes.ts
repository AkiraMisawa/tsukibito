import { globSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type { Note } from "../shared/notes.ts";
import { UserError } from "./errors.ts";
import type { Experts } from "./experts.ts";
import { isInside, routeInside } from "./permissions.ts";

const HEADING = /^#+\s+(.+?)\s*#*$/m;
const SKILL = "SKILL.md";

/** Lists what an expert knows, to show it to the user. */
export async function listNotes(experts: Experts, expert: string): Promise<Note[]> {
  const { directory } = experts.get(expert);
  const find = (kind: Note["kind"], pattern: string) =>
    globSync(pattern, { cwd: join(directory, kind) }).map((path) => ({ kind, path }));
  const found = [...find("knowledge", "**/*.md"), ...find("skills", `*/${SKILL}`)];
  const notes = found
    .map(({ kind, path }) => ({ kind, file: `${kind}/${path.replaceAll("\\", "/")}` }))
    .filter(({ kind, file }) => isInside(join(directory, file), join(directory, kind)))
    .map(async ({ kind, file }) => {
      const path = join(directory, file);
      const [text, { mtime }] = await Promise.all([readFile(path, "utf8"), stat(path)]);
      return { file, kind, title: titleOf(file, text), updatedAt: mtime.toISOString() };
    });
  return (await Promise.all(notes)).sort((a, b) => a.file.localeCompare(b.file));
}

/** The text without the settings at the top of a skill */
export async function readNote(experts: Experts, expert: string, file: string): Promise<string> {
  const known = (await listNotes(experts, expert)).some((note) => note.file === file);
  if (!known) throw new UserError("note-not-found", file, 404);
  const text = await readFile(join(experts.get(expert).directory, file), "utf8");
  return text.replace(/^---\r?\n.*?\r?\n---\r?\n/s, "");
}

/** Names a file in the folder of an expert as `listNotes` does. null if it is no note */
export function noteAt(directory: string, path: string): string | null {
  for (const kind of ["knowledge", "skills"]) {
    const route = routeInside(resolve(directory, path), join(directory, kind))?.replaceAll("\\", "/");
    if (route && (kind === "knowledge" ? /\.md$/ : /^[^/]+\/SKILL\.md$/).test(route)) return `${kind}/${route}`;
  }
  return null;
}

export function titleOf(file: string, text: string): string {
  // Every skill has the same file name, so take the name of its folder.
  const name = basename(file) === SKILL ? basename(dirname(file)) : basename(file, ".md");
  return HEADING.exec(text)?.[1] ?? name;
}
