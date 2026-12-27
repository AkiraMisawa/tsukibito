import type { Problem } from "../shared/problems.ts";
import type { SyncState } from "../shared/sharing.ts";
import { toProblem, UserError } from "./errors.ts";
import type { GitOptions } from "./git.ts";
import type { Asking, News } from "./gitCopy.ts";

const UPDATE_INTERVAL_MS = 5 * 60_000;
/** Keeps Git Credential Manager from opening a window to sign in while nobody is waiting for it. */
const QUIET = { GCM_INTERACTIVE: "never" };
/** How often to begin again when others send something at the same time */
const ATTEMPTS = 3;

/** Files on this computer that belong to a repository */
export type Copy = {
  /** When it last had everything from the repository, or null if it never did */
  readonly updatedAt: string | null;
  /** Downloads what the repository has. The files stay as they are. */
  fetch(asking?: Asking): Promise<News>;
  /** Whether `takeIn` would change files that a reply in progress may be using */
  changesFiles(news: News): Promise<boolean>;
  /** Makes the files up to date. */
  takeIn(news: News): Promise<void>;
  /** Sends what the repository doesn't have. Returns false if it has something new again. */
  send(news: News, asking?: Asking): Promise<boolean>;
};

type Options<C extends Copy> = {
  /** The copy that the settings ask for, with something that tells it from others */
  find: () => { id: string; copy: C } | null;
  /** Whether to update without being asked. The first time it does in any case. */
  isAutomatic: () => boolean;
  /** Runs `work`. If it `needsRest`, it doesn't while a reply is in progress. Returns whether it did. */
  run: (work: () => Promise<void>, needsRest: boolean) => Promise<boolean>;
};

/** Keeps a copy and its repository the same. */
export class Sync<C extends Copy> {
  readonly #options: Options<C>;
  /** The copy that the state below is about */
  #id: string | null = null;
  #updating: Promise<void> | null = null;
  #triedAt = 0;
  /** What was fetched and has to be taken in */
  #news: News | null = null;
  #problem: Problem | null = null;
  readonly #ending = new AbortController();

  constructor(options: Options<C>) {
    this.#options = options;
  }

  /** null if the settings name no repository. `more` adds what only this kind of copy has. */
  view<More>(more: (copy: C) => More): (SyncState & More) | null {
    const copy = this.#find();
    if (!copy) return null;
    return {
      ...more(copy),
      updatedAt: copy.updatedAt,
      updating: this.#updating !== null,
      waiting: this.#news !== null && this.#updating === null,
      problem: this.#problem,
    };
  }

  /** Called all the time. Updates if it is time for it. */
  check(): void {
    const copy = this.#find();
    if (!copy || this.#updating) return;
    if (this.#news) return void this.#start(() => this.#finish(copy, QUIET));
    if (Date.now() - this.#triedAt < UPDATE_INTERVAL_MS) return;
    // By naming the repository, the user has asked for the first time.
    const isFirst = !copy.updatedAt && !this.#triedAt;
    if (isFirst) void this.#start(() => this.#update(copy));
    else if (this.#options.isAutomatic()) void this.#start(() => this.#update(copy, QUIET));
  }

  /** Updates because the user asked for it, so Git may open a window to sign in. */
  async update(): Promise<void> {
    while (this.#updating) await this.#updating;
    const copy = this.#find();
    if (copy) await this.#start(() => this.#update(copy));
  }

  /** null if the settings name no repository */
  get copy(): C | null {
    return this.#find();
  }

  /** Runs `work` while nothing comes in or goes out. */
  async use<T>(work: (copy: C | null, signal: AbortSignal) => Promise<T>): Promise<T> {
    while (this.#updating) await this.#updating;
    const result = work(this.#find(), this.#ending.signal);
    const done = () => void (this.#updating = null);
    this.#updating = result.then(done, done);
    return result;
  }

  /** Waits until the files are complete, but not for the server. The next start goes on with that. */
  async stop(): Promise<void> {
    this.#ending.abort();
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
  #find(): C | null {
    const found = this.#options.find();
    if (this.#updating === null && (found?.id ?? null) !== this.#id) {
      this.#id = found?.id ?? null;
      this.#triedAt = 0;
      this.#news = null;
      this.#problem = null;
    }
    return found?.copy ?? null;
  }

  async #update(copy: C, env?: GitOptions["env"], attempts = ATTEMPTS): Promise<void> {
    this.#triedAt = Date.now();
    this.#news = await copy.fetch({ env, signal: this.#ending.signal });
    await this.#finish(copy, env, attempts);
  }

  /** Takes in what was fetched, and sends the rest. */
  async #finish(copy: C, env?: GitOptions["env"], attempts = ATTEMPTS): Promise<void> {
    const news = this.#news!;
    const needsRest = await copy.changesFiles(news);
    if (!(await this.#options.run(() => copy.takeIn(news), needsRest))) return;
    this.#news = null;
    if (await copy.send(news, { env, signal: this.#ending.signal })) this.#problem = null;
    else if (attempts > 1) await this.#update(copy, env, attempts - 1);
    else throw new UserError("not-sent", "Others were faster");
  }
}
