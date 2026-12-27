import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isMissingFile, UserError } from "./errors.ts";
import { readIfExists } from "./files.ts";
import { git, type GitOptions, type GitOutput } from "./git.ts";

/** Two people who each add a file to the same knowledge both add a line to its index. Keep both. */
const ATTRIBUTES = "**/knowledge/index.md merge=union\n";

/** Where the app saves what a person hasn't looked at yet */
export const OWN_BRANCH = "tsukibito";

/** How Git asks the server. It may take very long to answer, so `signal` can end that. */
export type Asking = Pick<GitOptions, "env" | "signal">;

/** What a repository has now */
export type News = {
  /** null while the repository is empty */
  commit: string | null;
  /** The branch that counts */
  branch: string;
  /** What the app's own branch has, or null if there is none */
  own: string | null;
};

type Place = {
  /** The repository, wherever it is */
  address: string;
  /** Where its files are on this computer */
  directory: string;
  /** Where Git keeps the rest, if not in there */
  gitDirectory?: string;
  /** The Git to run, if it isn't the one on the PATH */
  program?: string;
};

type Options = Asking & Pick<GitOptions, "input">;

type PushResult = { taken: boolean; late: boolean; answer: string };

/** For answers of Git that the app looks into */
const inEnglish = (asking?: Asking): Asking => ({ ...asking, env: { ...asking?.env, LC_ALL: "C" } });

/** A copy of a repository on this computer that the app looks after */
export class GitCopy {
  readonly address: string;
  readonly program: string | undefined;
  readonly gitDirectory: string;
  readonly #place: Place;
  /** What Git needs to know for commits. Starting it takes a while on Windows, so it is asked once. */
  #author: Promise<string[]> | null = null;

  constructor(place: Place) {
    this.#place = place;
    this.address = place.address;
    this.program = place.program;
    this.gitDirectory = place.gitDirectory ?? join(place.directory, ".git");
  }

  /** When it last had everything from the repository, or null if it never did */
  get updatedAt(): string | null {
    return statSync(this.#mark, { throwIfNoEntry: false })?.mtime.toISOString() ?? null;
  }

  /** The branch that counts, as far as it is known */
  get branch(): string {
    return readIfExists(this.#mark) || "main";
  }

  /** Saves the time as the one of a file, so that it is still known after a restart. */
  markUpdated({ branch }: News): void {
    writeFileSync(this.#mark, branch);
  }

  /** Downloads what the repository has. The files stay as they are. */
  async fetch(asking?: Asking): Promise<News> {
    const { address, directory } = this.#place;
    if (/^\w+:\/\/[^/@]*:[^/]*@/.test(address)) throw new UserError("address-has-password");
    if (!/[/\\:]/.test(address)) throw new UserError("repository-address-incomplete", address);
    if (!existsSync(this.gitDirectory)) {
      mkdirSync(directory, { recursive: true });
      mkdirSync(dirname(this.gitDirectory), { recursive: true });
      await this.run(["init", "--quiet"]);
    }
    writeFileSync(join(this.gitDirectory, "info", "attributes"), ATTRIBUTES);
    const refs = ["HEAD", `refs/heads/${OWN_BRANCH}`];
    const listed = await this.run(["ls-remote", "--symref", "--", address, ...refs], asking);
    const commits = new Map(
      [...listed.matchAll(/^(\w+)\t(\S+)$/gm)].map(([, commit, ref]) => [ref!, commit!]),
    );
    // Mostly there is nothing new. Asking the server for it all the same would take a while.
    const isHere = await Promise.all([...commits.values()].map((commit) => this.includes(commit)));
    const missing = [...commits.keys()].filter((_, index) => !isHere[index]);
    if (missing.length > 0) await this.run(["fetch", "--quiet", "--", address, ...missing], asking);
    const [commit = null, own = null] = refs.map((ref) => commits.get(ref));
    const branch = /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(listed)?.[1] ?? "main";
    return { commit, branch, own };
  }

  /** Downloads a branch and returns its commit, or null if the repository doesn't have it any more. */
  async fetchBranch(branch: string, asking?: Asking): Promise<string | null> {
    const args = ["fetch", "--quiet", "--", this.address, `refs/heads/${branch}`];
    try {
      await this.run(args, inEnglish(asking));
    } catch (error) {
      if (/couldn't find remote ref/.test((error as Error).message)) return null;
      throw error;
    }
    return readFileSync(join(this.gitDirectory, "FETCH_HEAD"), "utf8").split("\t")[0]!;
  }

  /**
   * Merges a commit into the files. Returns the files where both sides have changed the same lines.
   * If there are any, the merge has to be ended or given up.
   */
  async merge(commit: string, options: string[] = []): Promise<string[]> {
    try {
      await this.runAsUser(["merge", "--quiet", "--no-verify", "--no-edit", ...options, commit]);
      return [];
    } catch (error) {
      const files = await this.list(["diff", "--name-only", "--diff-filter=U"]);
      if (files.length === 0) throw error;
      return files;
    }
  }

  /** Whether the app was stopped in the middle of a merge. The files may have marks of a conflict. */
  get isMerging(): boolean {
    return existsSync(join(this.gitDirectory, "MERGE_HEAD"));
  }

  async giveUpMerge(): Promise<void> {
    if (this.isMerging) await this.run(["merge", "--abort"]);
  }

  /** `late` means that someone else has changed the branch in the meantime. */
  async push(branch: string, asking?: Asking, commit = "HEAD"): Promise<PushResult> {
    const args = ["push", "--", this.#place.address, `${commit}:refs/heads/${branch}`];
    try {
      const { stderr } = await this.read(args, inEnglish(asking));
      return { taken: true, late: false, answer: stderr };
    } catch (error) {
      const answer = (error as Error).message;
      return { taken: false, late: /^ ! \[rejected\]/m.test(answer), answer };
    }
  }

  /** The same repository with the files in another folder */
  at(directory: string): GitCopy {
    return new GitCopy({ ...this.#place, directory, gitDirectory: this.gitDirectory });
  }

  /** The hash of a commit or a file, or null if it doesn't exist */
  find(name: string): Promise<string | null> {
    return this.run(["rev-parse", "--verify", "--quiet", name]).then(
      (found) => found.trim(),
      () => null,
    );
  }

  /** Whether a commit is a part of another, or of what the copy has */
  includes(commit: string, other = "HEAD"): Promise<boolean> {
    return this.run(["merge-base", "--is-ancestor", commit, other]).then(
      () => true,
      () => false,
    );
  }

  /** Runs a command of Git that lists files. */
  async list([command = "", ...args]: string[], options?: Options): Promise<string[]> {
    return (await this.run([command, "-z", ...args], options)).split("\0").filter(Boolean);
  }

  /** Commits need a name. Git asks for one if the user has never set it. */
  async runAsUser(args: string[], options?: Options): Promise<string> {
    this.#author ??= this.run(["config", "user.email"])
      .catch(() => "")
      .then((known) =>
        known ? [] : ["-c", "user.name=tsukibito", "-c", "user.email=tsukibito@localhost"],
      );
    return this.run(["-c", "commit.gpgSign=false", ...(await this.#author), ...args], options);
  }

  async run(args: string[], options?: Options): Promise<string> {
    try {
      return (await this.read(args, options)).stdout.toString();
    } catch (error) {
      if (isMissingFile(error)) throw new UserError("git-missing");
      throw new UserError("git-failed", (error as Error).message);
    }
  }

  get #mark(): string {
    return join(this.gitDirectory, "tsukibito-updated");
  }

  /** Runs Git and returns the bytes that it writes. */
  read(args: string[], options?: Options): Promise<GitOutput> {
    const { directory, program } = this.#place;
    const place = [`--git-dir=${this.gitDirectory}`, `--work-tree=${directory}`];
    return git([...place, ...args], { ...options, directory, program });
  }
}
