import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Problem } from "../shared/problems.ts";
import type { Sharing } from "../shared/sharing.ts";
import { sharedExperts, type Config } from "./config.ts";
import { isMissingFile, toProblem, UserError } from "./errors.ts";
import { sharedFolders } from "./experts.ts";
import { git } from "./git.ts";

const UPDATE_INTERVAL_MS = 5 * 60_000;
/** Keeps Git Credential Manager from opening a window to sign in while nobody is waiting for it. */
const QUIET = { GCM_INTERACTIVE: "never" };
/** Two people who each add a file to the same knowledge both add a line to its index. Keep both. */
const ATTRIBUTES = "**/knowledge/index.md merge=union\n";

type Options = {
  home: string;
  config: () => Config;
  /** Runs `work` unless a reply is in progress. Returns whether it did. */
  whenIdle: (work: () => Promise<void>) => Promise<boolean>;
};

/**
 * Keeps this computer's copy of the repository with the shared experts up to date.
 * What the experts noted here and hasn't reached the repository yet stays in the copy.
 */
export class SharedExperts {
  readonly #options: Options;
  /** The copy that the state below is about */
  #directory: string | null = null;
  #updating: Promise<void> | null = null;
  #triedAt = 0;
  /** The commit that was fetched and has to be taken in */
  #news: string | null = null;
  #problem: Problem | null = null;

  constructor(options: Options) {
    this.#options = options;
  }

  /** Returns null if the settings name no repository. */
  view(): Sharing | null {
    const place = this.#place();
    if (!place) return null;
    return {
      updatedAt: updatedAt(place.directory),
      updating: this.#updating !== null,
      waiting: this.#news !== null && this.#updating === null,
      problem: this.#problem,
      experts: sharedFolders(place.directory).length,
    };
  }

  /** Called all the time. Updates if it is time for it. */
  check(): void {
    if (!this.#place() || this.#updating) return;
    if (this.#news) return void this.#start(() => this.#takeIn());
    if (Date.now() - this.#triedAt < UPDATE_INTERVAL_MS) return;
    // By naming the repository, the user has asked for the first copy.
    const isFirst = !existsSync(this.#directory!);
    if (isFirst) void this.#start(() => this.#update());
    else if (this.#options.config().sharing.autoUpdate) void this.#start(() => this.#update(QUIET));
  }

  /** Updates because the user asked for it, so Git may open a window to sign in. */
  async update(): Promise<void> {
    if (!this.#place()) return;
    while (this.#updating) await this.#updating;
    await this.#start(() => this.#update());
  }

  /** Waits for what is in progress. */
  async stop(): Promise<void> {
    await this.#updating;
  }

  #start(work: () => Promise<void>): Promise<void> {
    this.#updating = work()
      .catch((error) => {
        this.#news = null;
        this.#problem = toProblem(error);
      })
      .finally(() => (this.#updating = null));
    return this.#updating;
  }

  /** Forgets the state of another copy when the settings have changed. */
  #place(): ReturnType<typeof sharedExperts> {
    const place = sharedExperts(this.#options.config(), this.#options.home);
    if (this.#updating === null && place?.directory !== this.#directory) {
      this.#directory = place?.directory ?? null;
      this.#triedAt = 0;
      this.#news = null;
      this.#problem = null;
    }
    return place;
  }

  async #update(env?: Record<string, string>): Promise<void> {
    this.#triedAt = Date.now();
    const { directory, address } = this.#place()!;
    if (/^\w+:\/\/[^/@]*:[^/]*@/.test(address)) throw new UserError("address-has-password");
    if (!existsSync(join(directory, ".git"))) {
      mkdirSync(directory, { recursive: true });
      await this.#git(["init", "--quiet"]);
    }
    writeFileSync(join(directory, ".git", "info", "attributes"), ATTRIBUTES);
    // A new repository has nothing to fetch yet.
    const [head] = (await this.#git(["ls-remote", "--", address, "HEAD"], env)).split("\t");
    if (head) await this.#git(["fetch", "--quiet", "--", address, "HEAD"], env);
    this.#news = head || null;
    await this.#takeIn();
  }

  async #takeIn(): Promise<void> {
    const isDone = await this.#options.whenIdle(async () => {
      if (this.#news) await this.#merge(this.#news);
      markUpdated(this.#directory!);
    });
    if (!isDone) return;
    this.#news = null;
    this.#problem = null;
  }

  async #merge(news: string): Promise<void> {
    // The app was stopped in the middle of the last one. Its files may have marks of a conflict.
    if (existsSync(join(this.#directory!, ".git", "MERGE_HEAD"))) await this.#git(["merge", "--abort"]);
    const isKnown = this.#git(["merge-base", "--is-ancestor", news, "HEAD"]);
    if (await isKnown.then(() => true, () => false)) return;
    if (await this.#git(["status", "--porcelain"])) {
      await this.#git(["add", "--all"]);
      await this.#commit(["commit", "--quiet", "--no-verify", "-m", "Keep what was noted here"]);
    }
    try {
      await this.#commit(["merge", "--quiet", "--no-verify", "--no-edit", news]);
    } catch (error) {
      const files = await this.#git(["diff", "--name-only", "--diff-filter=U"]);
      if (!files) throw error;
      await this.#git(["merge", "--abort"]);
      throw new UserError("sharing-conflict", files.trim().replaceAll("\n", ", "));
    }
  }

  /** Commits need a name. Git asks for one if the user has never set it. */
  async #commit(args: string[]): Promise<void> {
    const known = await this.#git(["config", "user.email"]).catch(() => null);
    const name = known ? [] : ["-c", "user.name=tsukibito", "-c", "user.email=tsukibito@localhost"];
    await this.#git(["-c", "commit.gpgSign=false", ...name, ...args]);
  }

  async #git(args: string[], env?: Record<string, string>): Promise<string> {
    const program = this.#options.config().gitPath;
    try {
      const { stdout } = await git(args, { directory: this.#directory!, env, program });
      return stdout.toString();
    } catch (error) {
      if (isMissingFile(error)) throw new UserError("git-missing");
      throw new UserError("git-failed", (error as Error).message);
    }
  }
}

/** Saved as the time of a file, so that it is still known after a restart */
const markOf = (directory: string) => join(directory, ".git", "tsukibito-updated");

function markUpdated(directory: string): void {
  writeFileSync(markOf(directory), "");
}

function updatedAt(directory: string): string | null {
  return statSync(markOf(directory), { throwIfNoEntry: false })?.mtime.toISOString() ?? null;
}
