import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ChangedFile, ChangedText, Compared, FileChange } from "../shared/chat.ts";
import { readChangedFiles, readDifference, readHunks } from "./difference.ts";
import { decodeText, removeFolder } from "./files.ts";
import { git, type GitOptions, type GitOutput } from "./git.ts";
import { merge, requireResolved } from "./merge.ts";
import type { Repository } from "./repositoryAddress.ts";

/** A copy of a repository for one request */
export type Copy = { directory: string; base: string };

/** The two commits between which a pull request changes something */
export type Commits = { from: string; to: string };

/** Longer texts would keep the screen busy for seconds. */
const MOST_BYTES = 1_000_000;

/** What a request wants to change */
export type Change = {
  /** The branch it starts from */
  base: string;
  /** The branch that was published for this request before, or null */
  branch: string | null;
  /**
   * What differs from what was published before. If the copy has taken in the base branch since then, what
   * differs from that, which is all that the pull request changes.
   */
  files: FileChange[];
  /** Whether the copy has taken in the base branch since then */
  takesIn: boolean;
  /** The files in which there were conflicts since then */
  conflicts: string[];
  /** For `publish` */
  tree: string;
};

/**
 * The files of a copy that are different. `tree` is the id of all its files together, and `isChanged`
 * whether the work has changed any of them, also if that is published.
 */
export type ChangedFiles = { files: ChangedFile[]; tree: string; isChanged: boolean };

/** What came of taking in what others have published */
export type News = {
  /** The branches that had something new */
  branches: string[];
  /** Where Git could not merge, in its words. The files have its marks there */
  conflicts: string[];
  /** Whether there can be more, because the conflicts came first */
  isPart: boolean;
  /** The commit with which `change` compares the copy from now on */
  commit: string;
};

/**
 * Downloads repositories and makes copies of them for requests.
 *
 * Commands of an expert can change everything in a copy, also its `.git`, which could then make Git
 * start a program. So the app never runs Git with the `.git` of a copy. It has its own repository
 * for each address, the store, and only compares the files of the copy with that.
 */
export class Repositories {
  /** The Git to run, if it isn't the one on the PATH */
  readonly program: string | undefined;
  readonly #stores: string;
  readonly #workspaces: string;
  /** The last thing that is done with a store or an index. Git can't change one twice at the same time. */
  readonly #busy = new Map<string, Promise<unknown>>();

  constructor(home: string, program?: string) {
    this.program = program;
    this.#stores = join(home, "repositories");
    this.#workspaces = join(home, "work");
  }

  /** The folder for the copies of a request. Makes it, so that a sandbox can include it. */
  workspace(id: string): string {
    const directory = join(this.#workspaces, id);
    mkdirSync(directory, { recursive: true });
    return directory;
  }

  /** Where the app keeps what it has downloaded from an address. A copy reads its history there. */
  store({ name, address }: Repository): string {
    const hash = createHash("sha256").update(address).digest("hex").slice(0, 8);
    return join(this.#stores, `${name}-${hash}.git`);
  }

  isKnown(repository: Repository): boolean {
    return existsSync(this.store(repository));
  }

  /** Makes a copy of the latest state for a request, or returns the one that it already has. */
  async open(workspace: string, repository: Repository): Promise<Copy> {
    const store = this.store(repository);
    return this.#inOrder(store, async () => {
      const inStore = await this.#begin(store, repository.address);
      const directory = join(this.workspace(workspace), repository.name);
      const known = await this.#refs(store, workspace);
      if (known.base) return { directory, base: known.base };

      await inStore(["fetch", "--quiet", "--prune", "origin"]);
      await inStore(["remote", "set-head", "origin", "--auto"]);
      const head = text(await inStore(["symbolic-ref", "refs/remotes/origin/HEAD"]));
      const base = head.slice("refs/remotes/origin/".length);
      // Something can be left from an attempt that failed.
      rmSync(directory, { recursive: true, force: true });
      await this.#copy(store, directory, repository.address, base);
      const index = { env: { GIT_INDEX_FILE: this.#index(store, workspace) } };
      await inStore(["read-tree", head], index);
      // Otherwise Git reads all files again each time that it looks for changes.
      await this.#inCopy(workspace, repository)(["update-index", "-q", "--refresh"]);
      await inStore(["update-ref", `${refs(workspace)}/start/${base}`, head]);
      return { directory, base };
    });
  }

  /**
   * Makes a copy of the latest state of a pull request, to look into it. `base` is the branch that
   * it is meant for. The names of the folder and of the request are up to the caller.
   */
  async openPullRequest(
    workspace: string,
    repository: Repository,
    { number, base, folder }: { number: number; base: string; folder: string },
  ): Promise<{ directory: string; commits: Commits; target: string }> {
    const store = this.store(repository);
    return this.#inOrder(store, async () => {
      const inStore = await this.#begin(store, repository.address);
      const head = `${refs(workspace)}/head`;
      // The branch can be in another repository, but its commits are always here.
      const wanted = [`+refs/heads/${base}:refs/remotes/origin/${base}`, `+refs/pull/${number}/head:${head}`];
      await inStore(["fetch", "--quiet", "origin", ...wanted]);
      const to = text(await inStore(["rev-parse", head]));
      const target = text(await inStore(["rev-parse", `refs/remotes/origin/${base}`]));
      const from = text(await inStore(["merge-base", target, to]));
      const directory = join(this.workspace(workspace), folder);
      // Commands may have changed its settings, so it isn't used again.
      await removeFolder(directory);
      await this.#copy(store, directory, repository.address, base);
      await this.#git(["checkout", "--quiet", "--detach", to], { directory });
      return { directory, commits: { from, to }, target };
    });
  }

  /** What changes between two commits that were downloaded before */
  difference(repository: Repository, { from, to }: Commits): Promise<FileChange[]> {
    return readDifference(this.#inside(this.store(repository)), from, to);
  }

  /** The paths of all files in a commit, with forward slashes */
  async filesAt(repository: Repository, commit: string): Promise<string[]> {
    const inStore = this.#inside(this.store(repository));
    const listed = await inStore(["ls-tree", "-r", "-z", "--name-only", commit]);
    return text(listed, "").split("\0").filter((path) => path);
  }

  async readAt(repository: Repository, commit: string, path: string): Promise<string> {
    const inStore = this.#inside(this.store(repository));
    return text(await inStore(["cat-file", "blob", `${commit}:${path}`]), "");
  }

  /** The texts with these hashes, and where they differ. null if one of them is too long to show, or not a text */
  async readTexts(
    repository: Repository,
    { before, after }: ChangedText,
    withoutSpaces: boolean,
  ): Promise<Compared | null> {
    const inStore = this.#inside(this.store(repository));
    const read = async (hash: string | null) => {
      if (hash === null) return null;
      const { stdout } = await inStore(["cat-file", "blob", hash]);
      return stdout.length > MOST_BYTES ? null : decodeText(stdout);
    };
    const texts = { before: await read(before), after: await read(after) };
    const isMissing = (before && texts.before === null) || (after && texts.after === null);
    if (isMissing) return null;
    return { ...texts, hunks: before && after ? await readHunks(inStore, { before, after, withoutSpaces }) : null };
  }

  /** Compares a copy with what was published before, or with what it was made from or has taken in. */
  change(workspace: string, repository: Repository): Promise<Change> {
    return this.#inOrder(this.#index(this.store(repository), workspace), () => this.#change(workspace, repository));
  }

  /**
   * The same while the work goes on: only which files there are, also if they still have marks of a
   * conflict. null if the copy isn't complete yet.
   */
  changedFiles(workspace: string, repository: Repository): Promise<ChangedFiles | null> {
    const store = this.store(repository);
    return this.#inOrder(this.#index(store, workspace), async () => {
      const known = await this.#refs(store, workspace);
      if (!known.base) return null;
      const tree = await this.#writeTree(workspace, repository);
      const files = await readChangedFiles(this.#inside(store), known.taken ?? known.commit, tree);
      return { files, tree, isChanged: files.length > 0 || known.branch !== null };
    });
  }

  async #change(workspace: string, repository: Repository): Promise<Change> {
    const store = this.store(repository);
    const { base, branch, commit, taken, conflicts } = await this.#refs(store, workspace);
    if (!base) throw new Error(`Open ${repository.name} first`);

    const tree = await this.#writeTree(workspace, repository);
    const files = await readDifference(this.#inside(store), taken ?? commit, tree);
    requireResolved(files);
    return { base, branch, files, tree, takesIn: taken !== null, conflicts };
  }

  /** Puts the files of a copy into the store, and returns the tree with all of them. */
  async #writeTree(workspace: string, repository: Repository): Promise<string> {
    const inCopy = this.#inCopy(workspace, repository);
    // Not "git add", which would run Git in repositories inside of the copy.
    const listed = await inCopy(["ls-files", "-z", "-m", "-d", "-o", "--exclude-standard"]);
    // Those repositories end with a slash.
    const paths = text(listed, "").split("\0").filter((path) => path && !path.endsWith("/"));
    const input = [...new Set(paths)].map((path) => `${path}\0`).join("");
    await inCopy(["update-index", "--add", "--remove", "--replace", "-z", "--stdin"], input);
    return text(await inCopy(["write-tree"]));
  }

  /** The files of a copy as `change` has found them */
  async list(workspace: string, repository: Repository): Promise<string[]> {
    return text(await this.#inCopy(workspace, repository)(["ls-files", "-z"]), "").split("\0").filter(Boolean);
  }

  /**
   * Fetches what others have published, and merges it into a copy: first what they have pushed to the
   * branch of its pull request, then the branch that it is meant for. Commands can't do that, because
   * they see no sign-in. Stops after the first one with conflicts, so that the marks of two don't mix.
   * `isMerged` says whether the base branch has what this request has published before.
   */
  async takeIn(workspace: string, repository: Repository, isMerged: boolean): Promise<News> {
    const store = this.store(repository);
    const inOrder = (work: () => Promise<News>) =>
      this.#inOrder(store, () => this.#inOrder(this.#index(store, workspace), work));
    return inOrder(async () => {
      let { base, branch, tree } = await this.#change(workspace, repository);
      const inStore = this.#inside(store);
      const inCopy = this.#inCopy(workspace, repository);
      await inStore(["fetch", "--quiet", "--prune", "origin"]);
      const branches: string[] = [];
      let conflicts: string[] = [];
      for (const each of branch ? [branch, base] : [base]) {
        const theirs = `refs/remotes/origin/${each}`;
        const { commit, taken, conflicts: before } = await this.#refs(store, workspace);
        const known = taken ? [commit, taken] : [commit];
        // The branch can be gone, for example once its pull request is merged.
        if (text(await inStore(["for-each-ref", theirs])) === "") continue;
        // If its commits were squashed, Git doesn't see that the base branch has them.
        const from = isMerged && each === base && !taken ? commit : undefined;
        const news = await inStore(["rev-list", "--max-count=1", theirs, "--not", ...known]);
        if (text(news) === "" && !from) continue;

        const merged = await merge(inStore, { tree, known, theirs, from });
        // Git leaves a file alone that has changed since it was compared, and follows no link out of the copy.
        await inCopy(["update-index", "-q", "--refresh"]);
        await inCopy(["read-tree", "-m", "-u", "--no-recurse-submodules", tree, merged.tree]);
        // Comes last. If the app ends before this, the next time merges again. If it were the other way
        // round, the next published change would undo what the others did.
        const kind = each === branch ? "published" : branch ? "taken" : "start";
        const names = [...new Set([...before, ...merged.files])].join("\n");
        const list = text(await inStore(["hash-object", "-w", "--stdin"], { input: names }));
        await inStore(["update-ref", "--stdin"], {
          input: `update ${refs(workspace)}/${kind}/${each} ${theirs}\nupdate ${refs(workspace)}/conflicts ${list}\n`,
        });
        tree = merged.tree;
        conflicts = merged.conflicts;
        branches.push(each);
        if (conflicts.length > 0) break;
      }
      const { commit, taken } = await this.#refs(store, workspace);
      const isPart = conflicts.length > 0 && branches.at(-1) !== base;
      return { branches, conflicts, isPart, commit: text(await inStore(["rev-parse", taken ?? commit])) };
    });
  }

  /** Commits a change and pushes it. Returns what the server says, such as an address to go on. */
  async publish(
    workspace: string,
    repository: Repository,
    { tree, branch, message }: { tree: string; branch: string; message: string },
  ): Promise<string> {
    const store = this.store(repository);
    const { commit: before, taken } = await this.#refs(store, workspace);
    const inStore = this.#inside(store);
    const parents = [before, ...(taken ? [taken] : [])].flatMap((parent) => ["-p", parent]);
    const committed = await inStore(["commit-tree", tree, ...parents, "-F", "-"], { input: message });
    const commit = text(committed);
    const { stderr } = await inStore(["push", "origin", `${commit}:refs/heads/${branch}`]);
    const input = [
      `update ${refs(workspace)}/published/${branch} ${commit}\n`,
      ...(taken ? [`delete ${taken}\n`] : []),
      `delete ${refs(workspace)}/conflicts\n`,
    ].join("");
    // Not while a comparison still needs what is deleted here
    await this.#inOrder(this.#index(store, workspace), () => inStore(["update-ref", "--stdin"], { input }));
    return stderr;
  }

  /** Deletes the copies of a request. */
  async remove(workspace: string): Promise<void> {
    await removeFolder(join(this.#workspaces, workspace));
    if (!existsSync(this.#stores)) return;
    for (const name of readdirSync(this.#stores)) {
      const store = join(this.#stores, name);
      const listed = await this.#inside(store)(["for-each-ref", "--format=delete %(refname)", refs(workspace)]);
      if (listed.stdout.length === 0) continue;
      await this.#inside(store)(["update-ref", "--stdin"], { input: listed.stdout.toString() });
      const index = this.#index(store, workspace);
      await this.#inOrder(index, async () => rmSync(index, { force: true }));
      this.#busy.delete(index);
    }
  }

  /** What the store knows about a request */
  async #refs(store: string, workspace: string) {
    const listed = existsSync(store)
      ? text(await this.#inside(store)(["for-each-ref", "--format=%(refname)", refs(workspace)]))
      : "";
    const find = (kind: string) => {
      const prefix = `${refs(workspace)}/${kind}/`;
      return listed.split("\n").find((ref) => ref.startsWith(prefix))?.slice(prefix.length) ?? null;
    };
    const base = find("start");
    const branch = find("published");
    const commit = branch ? `${refs(workspace)}/published/${branch}` : `${refs(workspace)}/start/${base}`;
    /** What the copy has of the base branch, but the published branch doesn't have yet */
    const taken = find("taken") === null ? null : `${refs(workspace)}/taken/${base}`;
    // Names of files, one in each line. No Git command shows them, because they aren't a commit.
    const list = `${refs(workspace)}/conflicts`;
    const names = listed.split("\n").includes(list) ? text(await this.#inside(store)(["cat-file", "blob", list])) : "";
    return { base, branch, commit, taken, conflicts: names.split("\n").filter(Boolean) };
  }

  /** Runs Git with the files of a copy, but with the settings and the index of the store. */
  #inCopy(workspace: string, repository: Repository) {
    const store = this.store(repository);
    const directory = join(this.workspace(workspace), repository.name);
    const env = { GIT_INDEX_FILE: this.#index(store, workspace) };
    return (args: string[], input?: string) =>
      this.#git([`--git-dir=${store}`, `--work-tree=${directory}`, ...args], { directory, env, input });
  }

  /** Makes the store of an address if there is none yet, and returns a way to run Git in it. */
  async #begin(store: string, address: string) {
    const inStore = this.#inside(store);
    if (!existsSync(store)) {
      await this.#git(["init", "--quiet", "--bare", store]);
      await inStore(["remote", "add", "origin", "--", address]);
    }
    return inStore;
  }

  #index(store: string, workspace: string): string {
    return join(store, `${workspace}.index`);
  }

  async #inOrder<T>(store: string, work: () => Promise<T>): Promise<T> {
    const before = this.#busy.get(store) ?? Promise.resolve();
    const result = before.then(work, work);
    this.#busy.set(store, result);
    return result;
  }

  /** Makes a repository of its own that shares the history with the store, so that it takes no time. */
  async #copy(store: string, directory: string, address: string, base: string): Promise<void> {
    await this.#git(["init", "--quiet", "--initial-branch", base, directory]);
    const objects = join(store, "objects").replaceAll("\\", "/");
    writeFileSync(join(directory, ".git", "objects", "info", "alternates"), `${objects}\n`);
    const inCopy = (args: string[]) => this.#git(args, { directory });
    await inCopy(["remote", "add", "origin", "--", address]);
    const all = ["remotes/origin", "tags"].map((kind) => `+refs/${kind}/*:refs/${kind}/*`);
    await inCopy(["fetch", "--quiet", store, ...all]);
    await inCopy(["checkout", "--quiet", "-B", base, "--track", `origin/${base}`]);
  }

  #inside(store: string) {
    return (args: string[], options?: GitOptions) =>
      this.#git([`--git-dir=${store}`, ...args], options);
  }

  #git(args: string[], options?: GitOptions): Promise<GitOutput> {
    return git(args, { ...options, program: this.program });
  }
}

function refs(workspace: string): string {
  return `refs/tsukibito/${workspace}`;
}

function text({ stdout }: { stdout: Buffer }, end = "\n"): string {
  const all = stdout.toString();
  return end && all.endsWith(end) ? all.slice(0, -end.length) : all;
}
