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

/** What differs between two commits or trees */
export async function readDifference(run: Run, from: string, to: string): Promise<FileChange[]> {
  const [files, patch] = await Promise.all([
    listFiles(run, from, to),
    compare(run, from, to, "--patch", "--no-ext-diff", "--no-textconv", "--no-color"),
  ]);
  // Each name, followed by its part. A line ends with nothing but "\n" for Git.
  const parts = patch.split(/(?<![^\n])diff --git (.*)\n/).slice(1);
  return files.map(({ file }) => {
    const [name, ...texts] = parts.splice(0, 2);
    // A file that has become a link has two parts: one in which it goes, and one in which it comes.
    while (parts[0] === name) texts.push(...parts.splice(0, 2).slice(1));
    return { ...file, content: texts.map((text) => withoutHeader(decode(text))).join("\n") };
  });
}

/** The files that differ between two commits or trees, without what is different in them */
export async function readChangedFiles(run: Run, from: string, to: string): Promise<ChangedFile[]> {
  // In a file that is new or gone, everything is one change, so its text isn't needed.
  const [files, texts] = await Promise.all([
    listFiles(run, from, to),
    compare(run, from, to, "--diff-filter=M", "--unified=0", ...ALIKE),
  ]);
  const counts = texts.split(/(?:^|\n)diff --git /).slice(1).map((text) => text.split("\n@@ ").length - 1);
  return files.map(({ file, isModified }) => ({
    ...file,
    count: isModified ? counts.shift()! : file.added || file.removed ? 1 : 0,
  }));
}

/** `isModified` is false for a file that has become a link, too. */
async function listFiles(run: Run, from: string, to: string) {
  const list = await compare(run, from, to, "--raw", "--numstat", "-z");
  const parts = list.split("\0").filter(Boolean);
  // First come all hashes, each followed by its path, and then all numbers.
  const count = parts.filter((part) => part.startsWith(":")).length;
  return parts.slice(2 * count).map((line, index) => {
    const [added, removed, ...path] = line.split("\t");
    const [beforeMode, afterMode, before, after, letter] = parts[2 * index]!.slice(1).split(" ") as [string, string, string, string, string];
    // A repository inside of this one has a commit in the place of its text.
    const hasText = added !== "-" && beforeMode !== REPOSITORY && afterMode !== REPOSITORY;
    const file: Omit<FileChange, "content"> = {
      path: decode(path.join("\t")),
      state: letter === "A" ? "added" : letter === "D" ? "deleted" : "changed",
      // Git gives no numbers for files that aren't text.
      added: Number(added) || 0,
      removed: Number(removed) || 0,
      texts: hasText ? { before: exists(before), after: exists(after) } : null,
    };
    return { file, isModified: letter === "M" };
  });
}

async function compare(run: Run, from: string, to: string, ...form: string[]): Promise<string> {
  const { stdout } = await run([...ALL_MARKS, "diff-tree", "-r", "--no-renames", ...form, from, to]);
  // Every character stands for one byte, because the files can have different encodings.
  return stdout.toString("latin1");
}

/** Where two versions of a file differ, with a few lines around it. See `Compared` */
export async function readHunks(run: Run, before: string, after: string): Promise<string> {
  // Otherwise the settings of the user could join hunks.
  const { stdout } = await run([...ALL_MARKS, "diff", "--unified=4", "--inter-hunk-context=0", ...ALIKE, before, after]);
  const patch = stdout.toString("latin1");
  return patch.slice(patch.indexOf("\n@@ ") + 1).replace(/^([ +-])[^\n]*/gm, "$1");
}

/** So that an empty line has a mark like the others, whatever the user has set */
const ALL_MARKS = ["-c", "diff.suppressBlankEmpty=false"];

/** So that Git finds the same changes when it counts and when it shows them, whatever the user has set */
const ALIKE = ["--diff-algorithm=myers", "--indent-heuristic", "--no-ext-diff", "--no-textconv", "--no-color"];

/** The mode of a repository inside of another one */
const REPOSITORY = "160000";

/** Git writes zeros for a file that isn't there. */
const exists = (hash: string) => (/^0+$/.test(hash) ? null : hash);

/** Drops the lines with names and hashes. Those about a new or deleted file and its rights stay. */
function withoutHeader(patch: string): string {
  const start = patch.search(/^@@/m);
  const header = start === -1 ? patch : patch.slice(0, start);
  const changes = start === -1 ? "" : patch.slice(start);
  return (header.replace(/^(index|---|\+\+\+) .*\n/gm, "") + changes).replace(/\n$/, "");
}

function decode(bytes: string): string {
  const buffer = Buffer.from(bytes, "latin1");
  return decodeText(buffer) ?? buffer.toString();
}
