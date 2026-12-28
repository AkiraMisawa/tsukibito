import { globSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { normalize, wordsOf } from "../shared/words.ts";
import type { Experts } from "./experts.ts";
import { isInside } from "./permissions.ts";

const MAX_FILES = 10;
const MAX_LINES = 3;
const MAX_LINE_LENGTH = 200;
const MAX_FILE_LENGTH = 20_000;

export type FoundKnowledge = {
  expert: string;
  /** Relative to the knowledge folder, with / on every system */
  file: string;
  /** The first lines that contain a word of the search */
  lines: string[];
};

/** Searches the knowledge of all experts. Returns the files that contain the most of the words. */
export async function findKnowledge(experts: Experts, query: string): Promise<FoundKnowledge[]> {
  const words = wordsOf(query);
  const files = experts
    .list()
    .filter(({ problem }) => !problem)
    .flatMap(({ id }) => {
      const folder = knowledgeFolder(experts, id);
      return globSync("**/*.md", { cwd: folder })
        .filter((path) => isInside(join(folder, path), folder))
        .map((path) => ({ expert: id, file: path.replaceAll("\\", "/"), path: join(folder, path) }));
    });
  const searched = await Promise.all(
    files.map(async ({ expert, file, path }) => {
      const text = await readFile(path, "utf8");
      const target = normalize(`${file}\n${text}`);
      const lines = text
        .split(/\r?\n/)
        .filter((line) => words.some((word) => normalize(line).includes(word)))
        .slice(0, MAX_LINES)
        .map((line) => line.trim().slice(0, MAX_LINE_LENGTH));
      return { expert, file, lines, matches: words.filter((word) => target.includes(word)).length };
    }),
  );
  const most = Math.max(1, ...searched.map(({ matches }) => matches));
  return searched
    .filter(({ matches }) => matches === most)
    .slice(0, MAX_FILES)
    .map(({ matches: _, ...found }) => found);
}

export async function readKnowledge(experts: Experts, expert: string, file: string): Promise<string> {
  const folder = knowledgeFolder(experts, expert);
  const path = join(folder, file);
  if (!isInside(path, folder)) throw new Error("Only files in the knowledge folder can be read");
  const text = await readFile(path, "utf8");
  return text.length > MAX_FILE_LENGTH
    ? `${text.slice(0, MAX_FILE_LENGTH)}\n(rest left out)`
    : text;
}

function knowledgeFolder(experts: Experts, expert: string): string {
  return join(experts.get(expert).directory, "knowledge");
}
