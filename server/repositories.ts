import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FileChange } from "../shared/chat.ts";
import { decodeText } from "./files.ts";
import { git, type GitOptions, type GitOutput } from "./git.ts";
import type { Repository } from "./repositoryAddress.ts";

/** A copy of a repository for one request */
export type Copy = { directory: string; base: string };

/** What a request wants to change */
export type Change = {
  /** The branch it starts from */
  base: string;
  /** The branch that was published for this request before, or null */
  branch: string | null;
  files: FileChange[];
  /** For `publish` */
  tree: string;
};

/** Longer differences are left out, because nobody reads them on the screen. */
const MOST_CHARACTERS = 100_000;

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
  /** The last thing that is done with a store. Git can't fetch twice at the same time. */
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
      const inStore = this.#inside(store);
      if (!existsSync(store)) {
        await this.#git(["init", "--quiet", "--bare", store]);
        await inStore(["remote", "add", "origin", "--", repository.address]);
      }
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
      await inStore(["update-ref", `${refs(workspace)}/start/${base}`, head]);
      return { directory, base };
    });
  }

  /** Compares a copy with what was published before, or with what it was made from. */
  async change(workspace: string, repository: Repository): Promise<Change> {
    const store = this.store(repository);
    const { base, branch, commit } = await this.#refs(store, workspace);
    if (!base) throw new Error(`Open ${repository.name} first`);

    const directory = join(this.workspace(workspace), repository.name);
    const env = { GIT_INDEX_FILE: this.#index(store, workspace) };
    const inCopy = (args: string[], input?: string) =>
      this.#git([`--git-dir=${store}`, `--work-tree=${directory}`, ...args], { directory, env, input });
    // Not "git add", which would run Git in repositories inside of the copy.
    const listed = await inCopy(["ls-files", "-z", "-m", "-d", "-o", "--exclude-standard"]);
    // Those repositories end with a slash.
    const paths = text(listed, "").split("\0").filter((path) => path && !path.endsWith("/"));
    const input = [...new Set(paths)].map((path) => `${path}\0`).join("");
    await inCopy(["update-index", "--add", "--remove", "--replace", "-z", "--stdin"], input);
    const tree = text(await inCopy(["write-tree"]));
    return { base, branch, files: await this.#difference(store, commit!, tree), tree };
  }

  /** Commits a change and pushes it. Returns what the server says, such as an address to go on. */
  async publish(
    workspace: string,
    repository: Repository,
    { tree, branch, message }: { tree: string; branch: string; message: string },
  ): Promise<string> {
    const store = this.store(repository);
    const { commit: parent } = await this.#refs(store, workspace);
    const inStore = this.#inside(store);
    const committed = await inStore(["commit-tree", tree, "-p", parent!, "-F", "-"], { input: message });
    const commit = text(committed);
    const { stderr } = await inStore(["push", "origin", `${commit}:refs/heads/${branch}`]);
    await inStore(["update-ref", `${refs(workspace)}/published/${branch}`, commit]);
    return stderr;
  }

  /** Deletes the copies of a request. */
  async remove(workspace: string): Promise<void> {
    const options = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 };
    rmSync(join(this.#workspaces, workspace), options);
    if (!existsSync(this.#stores)) return;
    for (const name of readdirSync(this.#stores)) {
      const store = join(this.#stores, name);
      const listed = await this.#inside(store)(["for-each-ref", "--format=delete %(refname)", refs(workspace)]);
      if (listed.stdout.length === 0) continue;
      await this.#inside(store)(["update-ref", "--stdin"], { input: listed.stdout.toString() });
      rmSync(this.#index(store, workspace), { force: true });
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
    return { base, branch, commit };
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

  async #difference(store: string, from: string, to: string): Promise<FileChange[]> {
    const compare = async (form: string[]) => {
      const args = ["diff-tree", "-r", "--no-renames", ...form, from, to];
      const { stdout } = await this.#inside(store)(args);
      // Every character stands for one byte, because the files can have different encodings.
      return stdout.toString("latin1");
    };
    const numbers = (await compare(["--numstat", "-z"])).split("\0").filter(Boolean);
    const patch = await compare(["--patch", "--no-ext-diff", "--no-textconv", "--no-color"]);
    const parts = patch.split(/^diff --git .*\n/m).slice(1);
    return numbers.map((line, index) => {
      const [added, removed, ...path] = line.split("\t");
      const content = withoutHeader(decode(parts[index]!));
      return {
        path: decode(path.join("\t")),
        // Git gives no numbers for files that aren't text.
        added: Number(added) || 0,
        removed: Number(removed) || 0,
        content: content.length > MOST_CHARACTERS ? null : content,
      };
    });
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

function text({ stdout }: { stdout: Buffer }, end = "\n"): string {
  const all = stdout.toString();
  return end && all.endsWith(end) ? all.slice(0, -end.length) : all;
}
