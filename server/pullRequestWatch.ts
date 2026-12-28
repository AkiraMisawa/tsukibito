import { join } from "node:path";
import type { MergeDecision, PullRequest } from "../shared/pullRequests.ts";
import type { Problem } from "../shared/problems.ts";
import { toProblem, UserError } from "./errors.ts";
import { readIfExists, writeJson } from "./files.ts";
import { QUIET } from "./git.ts";
import { forgeOf, ForgeError, type Forge } from "./pullRequests.ts";
import { describeNeeds, lookAt, type PullRequestView } from "./reviews.ts";

const CHECK_INTERVAL_MS = 60_000;
/** How often to look at a pull request on which nothing is running */
const QUIET_INTERVAL_MS = 5 * CHECK_INTERVAL_MS;
/** Checks can begin a while after a push. */
const BEGIN_MS = 10 * CHECK_INTERVAL_MS;
/** GitHub's words for an approval or something else that is missing, and for that it is still finding out */
const WAITING = ["blocked", "unknown"];

type Opened = Pick<PullRequest, "url" | "repository" | "number" | "title"> & {
  /** Of the repository */
  address: string;
};

type Stored = Opened &
  Pick<PullRequest, "state" | "checks" | "failed" | "comments" | "approved" | "problem"> & {
    /** When the expert has last published something (in ms) */
    pushedAt: number;
    /** The latest commit, once it is known */
    sha: string | null;
    /** The time of the latest comment (ISO 8601) */
    newest: string | null;
    /** The commit and the time up to which the user has decided what happens */
    settled: { sha: string | null; until: string | null };
    /** The commit that the user has agreed to merge */
    agreed?: string;
    /** The commit that the user merges without the app, if at all */
    left?: string;
    conflicts?: boolean;
    mergeProblem?: Problem;
    /** Whether the app has merged it */
    merged?: true;
  };

type Options = {
  /** The Git to run, if it isn't the one on the PATH */
  program?: string;
  isPaused: (chatId: string) => boolean;
};

/**
 * Looks after the pull requests that experts have opened, until they are merged or closed. This
 * involves no model: the user decides whether the expert goes on.
 */
export class PullRequestWatch {
  readonly #path: string;
  readonly #options: Options;
  /** By conversation */
  readonly #all: Map<string, Stored[]>;
  /** When to look again, by address */
  readonly #next = new Map<string, number>();
  #timer: NodeJS.Timeout | undefined;
  #checks: Promise<void> = Promise.resolve();
  #stopped = false;

  constructor(home: string, options: Options) {
    this.#path = join(home, "pull-requests.json");
    this.#options = options;
    this.#all = new Map(Object.entries(JSON.parse(readIfExists(this.#path) ?? "{}")));
  }

  start(): void {
    this.#timer = setInterval(() => void this.check(), CHECK_INTERVAL_MS);
    void this.check();
  }

  /** What is on its way is dropped, because another agent may keep the list by then. */
  stop(): void {
    this.#stopped = true;
    clearInterval(this.#timer);
  }

  /** Called whenever an expert has published something. */
  add(chatId: string, opened: Opened): void {
    const others = (this.#all.get(chatId) ?? []).filter(({ url }) => url !== opened.url);
    const known = this.#find(chatId, opened.url);
    const settled = known?.settled ?? { sha: null, until: null };
    const { comments = 0, newest = null, approved = false } = known ?? {};
    const added: Stored = {
      ...{ ...opened, pushedAt: Date.now(), comments, newest, approved, settled },
      // Further changes to it leave the title as it is.
      title: known?.title ?? opened.title,
      ...{ state: "open", checks: null, failed: [], sha: null, problem: null },
      mergeProblem: known?.agreed ? { code: "merge-changed" } : undefined,
    };
    this.#save(chatId, [...others, added]);
    this.#next.set(opened.url, 0);
    void this.check();
  }

  of(chatId: string): PullRequest[] {
    return (this.#all.get(chatId) ?? []).map((stored) => {
      const { url, repository, number, title, state, checks, failed, comments, approved, problem } = stored;
      const needsWork = needsDecision(stored);
      const conflicts = stored.conflicts ?? false;
      return {
        ...{ url, repository, number, title, state, checks, failed, comments, approved, conflicts },
        ...{ needsWork, problem },
        merge: {
          commit: stored.agreed || canDecide(stored) ? stored.sha : null,
          waitsFor: !stored.agreed ? null : isUnchecked(stored) ? "checks" : "approval",
          problem: stored.mergeProblem ?? null,
          done: stored.merged ?? false,
        },
      };
    });
  }

  /** Whether the user should decide something about one of them */
  needUser(chatId: string): boolean {
    return (this.#all.get(chatId) ?? []).some((each) => needsDecision(each) || each.mergeProblem);
  }

  /** `sha` is the commit that the user was shown. */
  decide(chatId: string, url: string, sha: string, decision: MergeDecision): void {
    const known = this.#find(chatId, url);
    const isFree = decision === "undo" ? known?.agreed : known && canDecide(known);
    if (!known || !isFree) throw new UserError("approval-over", undefined, 409);
    if (known.sha !== sha) throw new UserError("merge-changed", undefined, 409);
    if (decision === "merge" && known.conflicts) throw new UserError("merge-conflict", undefined, 409);
    const chosen = { agreed: undefined, left: undefined, mergeProblem: undefined };
    if (decision !== "merge") {
      this.#change(chatId, url, { ...chosen, left: decision === "leave" ? sha : undefined });
      return;
    }
    // If a check runs once more and fails, the user has to hear of it.
    this.#change(chatId, url, { ...chosen, agreed: sha, settled: { ...known.settled, sha: null } });
    this.#next.set(url, 0);
    void this.check();
  }

  /** What the expert still changes isn't what the user has agreed to. */
  hold(chatId: string): void {
    for (const { url, agreed } of this.#all.get(chatId) ?? []) {
      if (agreed) this.#change(chatId, url, { agreed: undefined });
    }
  }

  /** The user has decided what happens with everything that is known so far. */
  settle(chatId: string): void {
    const all = this.#all.get(chatId);
    if (!this.needUser(chatId) || !all) return;
    this.#save(
      chatId,
      all.map((each) => {
        const settled = { sha: each.sha, until: each.newest ?? each.settled.until };
        return { ...each, comments: 0, settled, mergeProblem: undefined };
      }),
    );
  }

  forget(chatId: string): void {
    if (this.#all.has(chatId)) this.#save(chatId, []);
  }

  /** What the pull requests of a request need, as they are now. For the expert to read */
  async needs(chatId: string): Promise<string> {
    const open = (this.#all.get(chatId) ?? []).filter(({ state }) => state === "open");
    const texts = await Promise.all(
      open.map(async ({ address, number, url, settled }) => {
        const forge = await forgeOf(address, { program: this.#options.program });
        const view = await lookAt(forge, number, settled.until);
        this.#update(chatId, url, view);
        return describeNeeds(forge, `Pull request ${number}: ${url}`, view);
      }),
    );
    return texts.join("\n\n");
  }

  /** Looks at what is due, one after the other. */
  check(now = Date.now()): Promise<void> {
    this.#checks = this.#checks.then(() => this.#check(now));
    return this.#checks;
  }

  async #check(now: number): Promise<void> {
    const { program, isPaused } = this.#options;
    const forges = new Map<string, Promise<Forge>>();
    for (const [chatId, all] of [...this.#all]) {
      for (const { url, address, number, state, settled } of all) {
        const isDue = state === "open" && now >= (this.#next.get(url) ?? 0);
        if (!isDue || this.#stopped || isPaused(chatId)) continue;
        const forge = forges.get(address) ?? forgeOf(address, { program, env: QUIET });
        forges.set(address, forge);
        try {
          const view = await lookAt(await forge, number, settled.until);
          this.#update(chatId, url, view);
          await this.#merge(chatId, url, await forge, view, now);
        } catch (error) {
          this.#change(chatId, url, { problem: toProblem(error) });
        }
        this.#plan(chatId, url, now);
      }
    }
  }

  /** Merges it if the user has agreed to what is there now, and nothing is in the way. */
  async #merge(
    chatId: string,
    url: string,
    forge: Forge,
    { sha, standing }: PullRequestView,
    now: number,
  ): Promise<void> {
    const known = this.#find(chatId, url);
    if (this.#stopped || !known?.agreed) return;
    const end = (change: Partial<Stored>) => this.#change(chatId, url, { agreed: undefined, ...change });
    // The user hears of failed checks and comments anyway.
    if (known.state !== "open" || needsDecision(known)) return end({});
    if (sha !== known.agreed) return end({ mergeProblem: { code: "merge-changed" } });
    if (known.conflicts) return end({ mergeProblem: { code: "merge-conflict" } });
    if (isUnchecked(known, now) || WAITING.includes(standing ?? "")) return;
    try {
      await forge.merge(known.number, sha);
      end({ state: "merged", merged: true });
    } catch (error) {
      // Without a clear answer from GitHub, the next look tells whether it is merged.
      if (!(error instanceof ForgeError) || error.status >= 500) throw error;
      end({ mergeProblem: toProblem(error) });
    }
  }

  #plan(chatId: string, url: string, now: number): void {
    const known = this.#find(chatId, url);
    const soon = known && (isUnchecked(known, now) || known.agreed);
    this.#next.set(url, now + (soon ? 0 : QUIET_INTERVAL_MS));
  }

  #update(chatId: string, url: string, view: PullRequestView): void {
    const known = this.#find(chatId, url);
    if (!known) return;
    const { state, sha, approved, comments } = view;
    const { until } = known.settled;
    // What someone writes with their approval doesn't stop what the user has agreed to.
    const fresh = comments.filter(({ at, approves }) => {
      return (until === null || Date.parse(at) > Date.parse(until)) && !(known.agreed && approves);
    });
    const failed = view.checks?.filter((check) => check.state === "failed").map(({ name }) => name) ?? [];
    const isRunning = view.checks?.some((check) => check.state === "running");
    const conflicts = view.conflicts ?? known.conflicts;
    const isResolved = !conflicts && known.mergeProblem?.code === "merge-conflict";
    this.#change(chatId, url, {
      ...{ state, sha, approved, failed, conflicts, problem: null },
      mergeProblem: isResolved ? undefined : known.mergeProblem,
      // All of them together are one piece of work.
      checks: !view.checks?.length ? null : isRunning ? "running" : failed.length > 0 ? "failed" : "passed",
      comments: fresh.length,
      newest: fresh.at(-1)?.at ?? known.newest,
    });
  }

  #find(chatId: string, url: string): Stored | undefined {
    return this.#all.get(chatId)?.find((each) => each.url === url);
  }

  #change(chatId: string, url: string, change: Partial<Stored>): void {
    const all = this.#all.get(chatId) ?? [];
    this.#save(chatId, all.map((each) => (each.url === url ? { ...each, ...change } : each)));
  }

  #save(chatId: string, all: Stored[]): void {
    if (this.#stopped) return;
    if (all.length > 0) this.#all.set(chatId, all);
    else this.#all.delete(chatId);
    writeJson(this.#path, Object.fromEntries(this.#all));
  }
}

/** Whether its checks still run, or may still begin */
function isUnchecked({ checks, pushedAt }: Stored, now = Date.now()): boolean {
  return checks === "running" || (checks === null && now - pushedAt < BEGIN_MS);
}

/** Whether the user can decide now that the app merges it */
function canDecide(stored: Stored): boolean {
  const { state, sha, checks, agreed, left } = stored;
  return state === "open" && sha !== null && sha !== left && !agreed && checks !== "failed" && !needsDecision(stored);
}

function needsDecision({ state, checks, sha, comments, settled }: Stored): boolean {
  return state === "open" && ((checks === "failed" && settled.sha !== sha) || comments > 0);
}
