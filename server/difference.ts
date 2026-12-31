import type { ChangedFile, FileChange } from "../shared/chat.ts";
import { decodeText } from "./files.ts";
import type { GitOutput } from "./git.ts";

/** Longer differences are left out, because nobody reads them on the screen. */
const MOST_CHARACTERS = 100_000;

export const shorten = ({ content, ...file }: FileChange): FileChange => ({
  ...file,
  content: content !== null && content.length > MOST_CHARACTERS ? null : content,
});

/** Starts Git in a repository */
type Run = (args: string[]) => Promise<GitOutput>;

/** Has Git see that a file has moved, with a limit of its own. An empty file could be any other one. */
const MOVES = ["--find-renames", "-l1000", "--no-rename-empty"];

/** What differs between two commits or trees. `isApart` keeps the two paths of a file that has moved apart. */
export async function readDifference(run: Run, from: string, to: string, isApart = false): Promise<FileChange[]> {
  const moves = isApart ? ["--no-renames"] : MOVES;
  const [files, patch] = await Promise.all([
    listFiles(run, from, to, moves),
    compare(run, from, to, ...moves, "--patch", "--no-ext-diff", "--no-textconv", "--no-color"),
  ]);
  const parts = splitPatch(patch);
  return files.map(({ file }) => {
    const [name, ...texts] = parts.shift()!;
    // A file that has become a link has two parts: one in which it goes, and one in which it comes.
    while (parts[0]?.[0] === name) texts.push(parts.shift()![1]);
    return { ...file, content: texts.map((text) => withoutHeader(decode(text))).join("\n") };
  });
}

/** Each name, with its part. A line ends with nothing but "\n" for Git. */
function splitPatch(patch: string): [name: string, text: string][] {
  const parts = patch.split(/(?<![^\n])diff --git (.*)\n/).slice(1);
  return parts.flatMap((name, index) => (index % 2 === 0 ? [[name, parts[index + 1]!]] : []));
}

/** The files that differ between two commits or trees, without what is different in them */
export async function readChangedFiles(run: Run, from: string, to: string): Promise<ChangedFile[]> {
  const read = async (...how: string[]) =>
    // In a file that is new or gone, everything is one change, so its text isn't needed.
    splitPatch(await compare(run, from, to, ...MOVES, "--diff-filter=MR", "--unified=0", ...ALIKE, ...how));
  const [files, differences] = await Promise.all([listFiles(run, from, to, MOVES), read()]);
  // Git looks once more only if that can find less.
  const others = differences.some(([, text]) => hasSameLines(text)) ? new Map(await read(IGNORE_SPACES)) : null;
  return files.map(({ file, isModified }) => {
    if (!isModified) return { ...file, count: file.added || file.removed ? 1 : 0 };
    const [name, text] = differences.shift()!;
    const numbers = countIn(text);
    // Git leaves out a file in which nothing else is different.
    const withoutSpaces = others && countIn(others.get(name) ?? "");
    const isLess = withoutSpaces && withoutSpaces.added + withoutSpaces.removed < numbers.added + numbers.removed;
    return { ...file, ...numbers, ...(isLess && { withoutSpaces }) };
  });
}

/** What stands in the parts of a patch without lines around the changes */
const hunksIn = (text: string) => text.split("\n@@ ").slice(1);

/** How many changes there are in such a patch, and how many lines are new and gone */
function countIn(text: string) {
  const hunks = hunksIn(text);
  const count = (mark: string) => hunks.reduce((sum, hunk) => sum + hunk.split(`\n${mark}`).length - 1, 0);
  return { added: count("+"), removed: count("-"), count: hunks.length };
}

/** Whether a line that is gone comes again with other spaces, somewhere in the same file */
function hasSameLines(text: string): boolean {
  const lines = hunksIn(text).flatMap((hunk) => hunk.split("\n").slice(1));
  const bare = (mark: string) => lines.filter((line) => line.startsWith(mark)).map((line) => line.slice(1).replace(/\s+/g, ""));
  const gone = new Set(bare("-"));
  return bare("+").some((line) => gone.has(line));
}

/** `isModified` is false for a file that has become a link, too. */
async function listFiles(run: Run, from: string, to: string, moves: string[]) {
  const list = (await compare(run, from, to, ...moves, "--raw", "--numstat", "-z")).split("\0");
  let next = 0;
  const take = (count: number) => list.slice(next, (next += count));
  // First come all hashes, each followed by its path, and then all numbers. A file that has moved has two paths.
  const entries: { about: string; paths: string[] }[] = [];
  while (list[next]?.startsWith(":")) {
    const [about] = take(1) as [string];
    entries.push({ about, paths: take(/ R\d+$/.test(about) ? 2 : 1) });
  }
  return entries.map(({ about, paths }) => {
    const [added, removed] = take(paths.length === 2 ? 3 : 1)[0]!.split("\t");
    const [beforeMode, afterMode, before, after, letters] = about.slice(1).split(" ") as [string, string, string, string, string];
    // A repository inside of this one has a commit in the place of its text.
    const hasText = added !== "-" && beforeMode !== REPOSITORY && afterMode !== REPOSITORY;
    const [path, moved] = paths.map(decode).reverse() as [string, string?];
    const file: Omit<FileChange, "content"> = {
      path,
      ...(moved !== undefined && { from: moved }),
      state: letters === "A" ? "added" : letters === "D" ? "deleted" : "changed",
      // Git gives no numbers for files that aren't text.
      added: Number(added) || 0,
      removed: Number(removed) || 0,
      version: `${afterMode} ${after}`,
      texts: hasText ? { before: exists(before), after: exists(after) } : null,
    };
    return { file, isModified: letters === "M" || moved !== undefined };
  });
}

/** The paths of all files that a change touches, also where they were before */
export const pathsOf = (files: Pick<FileChange, "path" | "from">[]): string[] =>
  files.flatMap(({ path, from }) => (from === undefined ? path : [from, path]));

async function compare(run: Run, from: string, to: string, ...form: string[]): Promise<string> {
  const { stdout } = await run([...ALL_MARKS, "diff-tree", "-r", ...form, from, to]);
  // Every character stands for one byte, because the files can have different encodings.
  return stdout.toString("latin1");
}

/** Where two versions of a file differ, with a few lines around it. See `Compared` */
export async function readHunks(run: Run, { before, after, withoutSpaces }: Wanted): Promise<string> {
  const how = withoutSpaces ? [...ALIKE, IGNORE_SPACES] : ALIKE;
  // Otherwise the settings of the user could join hunks.
  const { stdout } = await run([...ALL_MARKS, "diff", "--unified=4", "--inter-hunk-context=0", ...how, before, after]);
  const patch = stdout.toString("latin1");
  return patch.slice(patch.indexOf("\n@@ ") + 1).replace(/^([ +-])[^\n]*/gm, "$1");
}

type Wanted = { before: string; after: string; withoutSpaces: boolean };

/** Leaves out lines that differ only in spaces, tabs and how they end. */
const IGNORE_SPACES = "--ignore-all-space";

/** So that an empty line has a mark like the others, whatever the user has set */
const ALL_MARKS = ["-c", "diff.suppressBlankEmpty=false"];

/** So that Git finds the same changes when it counts and when it shows them, whatever the user has set */
const ALIKE = ["--diff-algorithm=myers", "--indent-heuristic", "--no-ext-diff", "--no-textconv", "--no-color"];

/** The mode of a repository inside of another one */
const REPOSITORY = "160000";

/** Git writes zeros for a file that isn't there. */
const exists = (hash: string) => (/^0+$/.test(hash) ? null : hash);

/** Drops the lines with names and hashes, and how alike they are. Those about a new or deleted file and its rights stay. */
function withoutHeader(patch: string): string {
  const start = patch.search(/^@@/m);
  const header = start === -1 ? patch : patch.slice(0, start);
  const changes = start === -1 ? "" : patch.slice(start);
  return (header.replace(/^(index|---|\+\+\+|similarity index|rename from|rename to) .*\n/gm, "") + changes).replace(/\n$/, "");
}

function decode(bytes: string): string {
  const buffer = Buffer.from(bytes, "latin1");
  return decodeText(buffer) ?? buffer.toString();
}
