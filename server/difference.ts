import type { ChangedFile, FileChange } from "../shared/chat.ts";
import { decodeText } from "./files.ts";
import type { GitOutput } from "./git.ts";

/** Longer differences are left out, because nobody reads them on the screen. */
const MOST_CHARACTERS = 100_000;

export const shorten = ({ content, ...file }: FileChange): FileChange => ({
  ...file,
  content: content !== null && content.length > MOST_CHARACTERS ? null : content,
});

/** What differs between two commits or trees. `run` starts Git in the repository. */
export async function readDifference(
  run: (args: string[]) => Promise<GitOutput>,
  from: string,
  to: string,
): Promise<FileChange[]> {
  const compare = async (form: string[]) => {
    const args = ["diff-tree", "-r", "--no-renames", ...form, from, to];
    const { stdout } = await run(args);
    // Every character stands for one byte, because the files can have different encodings.
    return stdout.toString("latin1");
  };
  const numbers = (await compare(["--numstat", "-z"])).split("\0").filter(Boolean);
  const patch = await compare(["--patch", "--no-ext-diff", "--no-textconv", "--no-color"]);
  const parts = patch.split(/^diff --git .*\n/m).slice(1);
  return numbers.map((line, index) => {
    const [added, removed, ...path] = line.split("\t");
    return {
      path: decode(path.join("\t")),
      // Git gives no numbers for files that aren't text.
      added: Number(added) || 0,
      removed: Number(removed) || 0,
      content: withoutHeader(decode(parts[index]!)),
    };
  });
}

/** The files that differ between two commits or trees, without what is different in them */
export async function readChangedFiles(
  run: (args: string[]) => Promise<GitOutput>,
  from: string,
  to: string,
): Promise<ChangedFile[]> {
  const { stdout } = await run(["diff-tree", "-r", "--no-renames", "--raw", "--numstat", "-z", from, to]);
  const parts = stdout.toString("latin1").split("\0").filter(Boolean);
  // First come all hashes, each followed by its path, and then all numbers.
  const count = parts.filter((part) => part.startsWith(":")).length;
  return parts.slice(2 * count).map((line, index) => {
    const [added, removed, ...path] = line.split("\t");
    const [beforeMode, afterMode, before, after, letter] = parts[2 * index]!.slice(1).split(" ") as [string, string, string, string, string];
    // A repository inside of this one has a commit in the place of its text.
    const hasText = added !== "-" && beforeMode !== REPOSITORY && afterMode !== REPOSITORY;
    return {
      path: decode(path.join("\t")),
      added: Number(added) || 0,
      removed: Number(removed) || 0,
      state: letter === "A" ? "added" : letter === "D" ? "deleted" : "changed",
      texts: hasText ? { before: exists(before), after: exists(after) } : null,
    };
  });
}

/** The mode of a repository inside of another one */
const REPOSITORY = "160000";

/** Git writes zeros for a file that isn't there. */
const exists = (hash: string) => (/^0+$/.test(hash) ? null : hash);

/** Drops the lines with names and hashes. Those about a new or deleted file and its rights stay. */
function withoutHeader(patch: string): string {
  const start = patch.search(/^@@/m);
  const header = start === -1 ? patch : patch.slice(0, start);
  const changes = start === -1 ? "" : patch.slice(start);
  return (header.replace(/^(index|---|\+\+\+) .*\n/gm, "") + changes).trimEnd();
}

function decode(bytes: string): string {
  const buffer = Buffer.from(bytes, "latin1");
  return decodeText(buffer) ?? buffer.toString();
}
