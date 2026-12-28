import type { FileChange } from "../shared/chat.ts";
import type { GitOptions, GitOutput } from "./git.ts";

type Run = (args: string[], options?: GitOptions) => Promise<GitOutput>;

/**
 * Git writes there what it has merged, and the names of these commits are the only ones it gets from here.
 * If the file has another name on one side, that comes after it. A repository can ask for longer marks.
 */
const MARKS = /^\+(?:<{7,}|>{7,}) [0-9a-f]{40,}(?::.*)?$/m;

export type Merged = {
  /** Has marks where both have changed the same lines */
  tree: string;
  /** The files with conflicts */
  files: string[];
  /** What Git says about the conflicts */
  conflicts: string[];
};

/**
 * Merges a commit into a tree without touching any files. `run` starts Git in a repository that has both, and
 * `known` are the commits that the tree comes from. Git finds out by itself from where on both differ,
 * unless `from` says so.
 */
export async function merge(
  run: Run,
  { tree, known, theirs, from }: { tree: string; known: string[]; theirs: string; from?: string },
): Promise<Merged> {
  const commit = async (what: string, parents: string[]) => {
    const names = parents.flatMap((parent) => ["-p", parent]);
    const { stdout } = await run(["commit-tree", `${what}^{tree}`, ...names, "-m", "For a merge"]);
    return stdout.toString().trim();
  };
  const start = from && [await commit(from, [])];
  const ours = await commit(tree, start || known);
  const others = start ? await commit(theirs, start) : (await run(["rev-parse", theirs])).stdout.toString().trim();
  const { stdout } = await run(
    ["-c", "core.quotePath=false", "merge-tree", "--write-tree", "--name-only", ours, others],
    // A model reads what Git says, and `merge-tree` ends with 1 if there are conflicts.
    { env: { LC_ALL: "C" }, allowsOne: true },
  ).catch((error: Error) => {
    throw new Error(`${error.message}\nMerging takes Git 2.38 or newer`);
  });
  const [listed = "", messages = ""] = stdout.toString().split("\n\n");
  const [merged = "", ...files] = listed.trimEnd().split("\n");
  const conflicts = messages.split("\n").filter((line) => line.startsWith("CONFLICT"));
  // A file can have such a name at its end.
  const name = (line: string) => line.replaceAll(` ${ours}`, " yours").replaceAll(` ${others}`, " theirs");
  return { tree: merged, files, conflicts: conflicts.map(name) };
}

/** Throws if nobody has resolved a conflict that `merge` has left. */
export function requireResolved(files: FileChange[]): void {
  const marked = files.filter(({ content }) => content !== null && MARKS.test(content));
  if (marked.length === 0) return;
  const names = marked.map(({ path }) => path).join(", ");
  throw new Error(`There are still marks of a conflict in ${names}. Resolve it and take them out first`);
}
