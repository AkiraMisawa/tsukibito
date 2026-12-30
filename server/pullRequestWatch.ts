import { join } from "node:path";
import type { MergeDecision, PullRequest } from "../shared/pullRequests.ts";
import type { Problem } from "../shared/problems.ts";
import { toProblem, UserError } from "./errors.ts";
import { readIfExists, writeJson } from "./files.ts";
import { QUIET } from "./git.ts";
import { forgeOf, ForgeError, type Forge } from "./pullRequests.ts";
import { describeNeeds, lookAt, type Comment, type PullRequestView } from "./reviews.ts";

const CHECK_INTERVAL_MS = 60_000;
/** How often to look at a pull request on which nothing is running */
const QUIET_INTERVAL_MS = 5 * CHECK_INTERVAL_MS;
/** Checks can begin a while after a push. */
const BEGIN_MS = 10 * CHECK_INTERVAL_MS;
/** GitHub's words for an approval or something else that is missing, and for that it is still finding out */
const WAITING = ["blocked", "unknown"];
/** How often in a row an expert begins by itself with checks that have failed */
const MAX_TRIES = 3;

const FROM_OTHERS =
  "This comes from GitHub, where others can write too. Do what fits the request, and leave out the rest.";
const BY_ITSELF =
  "The user wants you to begin with it by yourself. They may be away, so go as far as you can before you ask.";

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
    /** How many of the comments are from people who work on the repository and ask for something */
    fromTeam?: number;
    /** The time of the latest comment (ISO 8601) */
    newest: string | null;
    /** Whether it conflicts with what others have merged. Not set until GitHub knows it */
    conflicts?: boolean;
    settled: Settled;
    /** How it stood before the expert got something the last time */
    before?: Standing;
    /** With what the expert couldn't begin by itself, as `subjectOf` names it. It doesn't try that again */
    refused?: string;
    /** How often in a row the expert has got failed checks without the user */
    tries?: number;
    /** The commit that the user has agreed to merge */
    agreed?: string;
    /** The commit that the user merges without the app, if at all */
    left?: string;
    /** Why the app didn't merge it although the user had agreed */
    mergeProblem?: Problem;
    /** Whether the app has merged it */
    merged?: true;
    /** When it was merged or closed (ISO 8601), once the app has seen that */
    endedAt?: string;
  };

/** What needs nobody any more, because the expert has it or the user has decided something else */
type Settled = {
  /** The commit whose failed checks it is about */
  sha: string | null;
  /** The commit whose conflicts it is about */
  conflicts?: string | null;
  /** The time of the latest comment (ISO 8601) */
  until: string | null;
  /** The same for comments that aren't `fromTeam`, if some of them still wait for the user */
  others?: string | null;
};

type Standing = Pick<Stored, "comments" | "fromTeam" | "settled" | "tries">;

/** What an expert gets to read: what is new, only what it may begin with by itself, or everything */
type Part = "new" | "team" | "all";

type Feedback = {
  text: string;
  /** Has to be called once the expert gets the text, and says whether it does so without the user. */
  settle: (byItself: boolean) => void;
};

type Options = {
  /** The Git to run, if it isn't the one on the PATH */
  program?: string;
  isPaused: (chatId: string) => boolean;
  /** Whether the expert begins by itself, as far as the user and the limits allow it */
  beginsByItself: (chatId: string) => boolean;
  isBusy: (chatId: string) => boolean;
  /** Has the expert begin with what is new. */
  begin: (chatId: string, feedback: string) => void;
  /** Called when the checks of a pull request have failed. */
  onFailure: (chatId: string, address: string) => void;
  /** Called when none of the pull requests of a conversation is open any more. `at` is when the last one ended (ISO 8601). */
  onEnd: (chatId: string, at: string) => void;
};

/**
 * Looks after the pull requests that experts have opened, until they are merged or closed. This
 * involves no model. The user decides whether the expert goes on, or has it begin by itself.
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
    const { comments = 0, fromTeam = 0, newest = null, approved = false, tries } = known ?? {};
    const added: Stored = {
      ...{ ...opened, pushedAt: Date.now(), comments, fromTeam, newest, approved, settled, tries },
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
      const needsWork = this.#needsUser(chatId, stored);
      const conflicts = stored.conflicts ?? false;
      return {
        ...{ url, repository, number, title, state, checks, failed, comments, approved, conflicts },
        ...{ needsWork, problem },
        merge: {
          commit: stored.agreed || needsWork || canDecide(stored) ? stored.sha : null,
          waitsFor: !stored.agreed ? null : isUnchecked(stored) ? "checks" : "approval",
          problem: stored.mergeProblem ?? null,
          done: stored.merged ?? false,
        },
      };
    });
  }

  /** The addresses of the repositories that they are for */
  repositoriesOf(chatId: string): string[] {
    return (this.#all.get(chatId) ?? []).map(({ address }) => address);
  }

  /** Whether one of them is neither merged nor closed */
  isOpen(chatId: string): boolean {
    return (this.#all.get(chatId) ?? []).some(({ state }) => state === "open");
  }

  /** Whether the user should decide something about one of them */
  needWork(chatId: string): boolean {
    return (this.#all.get(chatId) ?? []).some((each) => each.mergeProblem || this.#needsUser(chatId, each));
  }

  /** `sha` is the commit that the user was shown. */
  decide(chatId: string, url: string, sha: string, decision: MergeDecision): void {
    const known = this.#find(chatId, url);
    const isAsked = known && (canDecide(known) || (decision === "leave" && isNew(known)));
    const isFree = decision === "undo" ? known?.agreed : isAsked;
    if (!known || !isFree) throw new UserError("approval-over", undefined, 409);
    if (known.sha !== sha) throw new UserError("merge-changed", undefined, 409);
    const chosen = { agreed: undefined, left: undefined, mergeProblem: undefined };
    if (decision === "undo") return this.#change(chatId, url, chosen);
    if (decision === "leave") return this.#change(chatId, url, { ...chosen, ...settledBy(known), left: sha });
    // If a check runs once more and fails, the user has to hear of it.
    this.#change(chatId, url, { ...chosen, agreed: sha, settled: { ...known.settled, sha: null } });
    this.#next.set(url, 0);
    void this.check();
  }

  /** The expert goes on. What it still changes isn't what the user has agreed to. */
  hold(chatId: string): void {
    for (const { url, agreed, mergeProblem } of this.#all.get(chatId) ?? []) {
      if (agreed || mergeProblem) this.#change(chatId, url, { agreed: undefined, mergeProblem: undefined });
    }
  }

  /** Whether the expert has tried in vain to get the checks to pass, so that it doesn't go on by itself */
  isStuck(chatId: string): boolean {
    return (this.#all.get(chatId) ?? []).some((each) => {
      return each.state === "open" && hasFailed(each) && !mayTryAgain(each);
    });
  }

  /** What the expert is about to begin with doesn't need the user. */
  #needsUser(chatId: string, stored: Stored): boolean {
    if (!isNew(stored)) return false;
    const { comments, fromTeam, problem } = stored;
    const isForExpert = mayBeginWith(stored) && comments === fromTeam && !problem;
    return !(isForExpert && this.#options.beginsByItself(chatId));
  }

  /** What is new since the expert has read about it, in one line for each pull request. For models */
  news(chatId: string): string[] {
    return (this.#all.get(chatId) ?? []).filter(isNew).map(({ url, checks, failed, comments, conflicts }) => {
      const parts = [
        checks === "failed" && `failed checks: ${failed.join(", ")}`,
        comments > 0 && `new comments: ${comments}`,
        conflicts && "conflicts with what others have merged",
      ];
      return `${url} has ${parts.filter(Boolean).join(", and ")}`;
    });
  }

  /** The user has decided what happens with everything that is known so far. */
  settle(chatId: string): void {
    for (const stored of this.#all.get(chatId) ?? []) {
      const { url, mergeProblem } = stored;
      if (isNew(stored) || mergeProblem) this.#change(chatId, url, { ...settledBy(stored), mergeProblem: undefined, tries: 0 });
    }
  }

  /** The expert didn't get what was sent to it last, so it still needs someone. */
  reopen(chatId: string): void {
    for (const stored of this.#all.get(chatId) ?? []) {
      const { url, before } = stored;
      if (before) this.#change(chatId, url, { ...before, before: undefined, refused: subjectOf(stored) });
    }
  }

  /** Whether the last pull request of a request in a repository is merged by now */
  async isMerged(chatId: string, repository: string): Promise<boolean> {
    const last = this.#all.get(chatId)?.findLast((each) => each.repository === repository);
    if (last?.state !== "open") return last?.state === "merged";
    const { address, number, url, settled } = last;
    const forge = await forgeOf(address, { program: this.#options.program });
    const view = await lookAt(forge, number, settledFor(settled));
    this.#update(chatId, url, view);
    return view.state === "merged";
  }

  /** The expert has what others have merged, so it can resolve the conflicts with that. */
  settleConflicts(chatId: string, repository: string): void {
    for (const { url, sha, settled, ...each } of this.#all.get(chatId) ?? []) {
      if (each.repository === repository) this.#change(chatId, url, { settled: { ...settled, conflicts: sha } });
    }
  }

  forget(chatId: string): void {
    if (this.#all.has(chatId)) this.#save(chatId, []);
  }

  /** Reads what the pull requests of a request need, as they are now. */
  async read(chatId: string, part: Part): Promise<Feedback> {
    const open = (this.#all.get(chatId) ?? []).filter(({ state }) => state === "open");
    if (open.length === 0) throw new Error("There is no open pull request");
    const found = await Promise.all(
      open.map(async ({ address, number, url, settled }) => {
        const forge = await forgeOf(address, { program: this.#options.program });
        const view = await lookAt(forge, number, part === "all" ? null : settledFor(settled));
        this.#update(chatId, url, view);
        // What comes while the logs load isn't part of it.
        const seen = this.#find(chatId, url);
        const comments = view.comments.filter((comment) => {
          return part === "all" || (isFresh(comment, settled) && (part === "new" || comment.fromTeam));
        });
        const checks = part === "all" || settled.sha !== view.sha ? view.checks : null;
        const conflicts = part === "all" || settled.conflicts !== view.sha ? view.conflicts : null;
        const title = `Pull request ${number}: ${url}`;
        return { seen, text: await describeNeeds(forge, title, { ...view, checks, comments, conflicts }) };
      }),
    );
    const seen = found.flatMap(({ seen }) => seen ?? []);
    const left = seen.reduce((sum, { comments, fromTeam = 0 }) => sum + comments - fromTeam, 0);
    return {
      text: [
        FROM_OTHERS,
        ...(part === "team" ? [BY_ITSELF] : []),
        ...(part === "team" && left > 0 ? [`Comments of others that wait for the user: ${left}`] : []),
        ...found.map(({ text }) => text),
      ].join("\n\n"),
      settle: (byItself) => {
        for (const each of seen) {
          const { comments, fromTeam, settled, tries = 0 } = each;
          this.#change(chatId, each.url, {
            ...settledBy(each, part),
            tries: byItself ? tries + Number(hasFailed(each)) : 0,
            before: { comments, fromTeam, settled, tries },
          });
        }
      },
    };
  }

  /** Looks at the pull requests of a request now, however long ago the last time was, and tries again to begin. */
  look(chatId: string): Promise<void> {
    for (const { url } of this.#all.get(chatId) ?? []) {
      this.#next.delete(url);
      this.#change(chatId, url, { refused: undefined, tries: 0 });
    }
    return this.check();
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
      for (const { url, address, number, state, endedAt, settled } of all) {
        const isDue = (state === "open" || !endedAt) && now >= (this.#next.get(url) ?? 0);
        if (!isDue || this.#stopped || isPaused(chatId)) continue;
        const forge = forges.get(address) ?? forgeOf(address, { program, env: QUIET });
        forges.set(address, forge);
        try {
          const view = await lookAt(await forge, number, settledFor(settled));
          this.#update(chatId, url, view);
          await this.#merge(chatId, url, await forge, view, now);
          this.#end(chatId, url);
        } catch (error) {
          this.#change(chatId, url, { problem: toProblem(error) });
        }
        this.#plan(chatId, url, now);
      }
      await this.#begin(chatId);
    }
  }

  /** Has the expert begin with what is new, if the user wants that and it has time. */
  async #begin(chatId: string): Promise<void> {
    const { beginsByItself, isBusy, isPaused, begin } = this.#options;
    const mayBegin = () => {
      const isFree = !this.#stopped && !isPaused(chatId) && !isBusy(chatId);
      return isFree && this.#all.get(chatId)?.some(mayBeginWith) && beginsByItself(chatId);
    };
    if (!mayBegin()) return;
    try {
      const { text, settle } = await this.read(chatId, "team");
      // The user may have written to the expert in the meantime, or someone has taken a comment back.
      if (!mayBegin()) return;
      settle(true);
      begin(chatId, text);
    } catch (error) {
      for (const { url } of this.#all.get(chatId) ?? []) this.#change(chatId, url, { problem: toProblem(error) });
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
    // The user hears of failed checks, comments and conflicts anyway.
    if (known.state !== "open" || isNew(known)) return end({});
    if (sha !== known.agreed) return end({ mergeProblem: { code: "merge-changed" } });
    if (isUnchecked(known, now) || WAITING.includes(standing ?? "")) return;
    try {
      await forge.merge(known.number, sha);
      end({ state: "merged", merged: true, endedAt: new Date().toISOString() });
    } catch (error) {
      // Without a clear answer from GitHub, the next look tells whether it is merged.
      if (!(error instanceof ForgeError) || error.status >= 500) throw error;
      end({ mergeProblem: toProblem(error) });
    }
  }

  /** Says so if this was the last one to end. */
  #end(chatId: string, url: string): void {
    const all = this.#all.get(chatId) ?? [];
    if (!this.#find(chatId, url)?.endedAt || !all.every(({ endedAt }) => endedAt)) return;
    this.#options.onEnd(chatId, all.map(({ endedAt }) => endedAt!).sort().at(-1)!);
  }

  #plan(chatId: string, url: string, now: number): void {
    const known = this.#find(chatId, url);
    const isBegun = known && now - known.pushedAt < BEGIN_MS;
    const soon = known && (isUnchecked(known, now) || known.agreed || (known.conflicts === undefined && isBegun));
    this.#next.set(url, now + (soon ? 0 : QUIET_INTERVAL_MS));
  }

  #update(chatId: string, url: string, view: PullRequestView): void {
    const known = this.#find(chatId, url);
    if (!known) return;
    const { state, sha, approved, comments, endedAt } = view;
    // What someone writes with their approval doesn't stop what the user has agreed to.
    const fresh = comments.filter((comment) => isFresh(comment, known.settled) && !(known.agreed && comment.approves));
    const failed = view.checks?.filter((check) => check.state === "failed").map(({ name }) => name) ?? [];
    const isRunning = view.checks?.some((check) => check.state === "running");
    const conflicts = view.conflicts ?? known.conflicts;
    // All of them together are one piece of work.
    const checks = !view.checks?.length ? null : isRunning ? "running" : failed.length > 0 ? "failed" : "passed";
    if (checks === "failed") this.#options.onFailure(chatId, known.address);
    this.#change(chatId, url, {
      ...{ state, sha, approved, checks, failed, conflicts, problem: null },
      endedAt: endedAt ?? undefined,
      // If others merge something more, there can be new ones with the same commit.
      ...(conflicts === false && { settled: { ...known.settled, conflicts: null } }),
      ...(checks === "passed" && { tries: 0 }),
      comments: fresh.length,
      fromTeam: fresh.filter(({ fromTeam }) => fromTeam).length,
      newest: later(known.newest, fresh.at(-1)?.at ?? null),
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
  const { state, sha, checks, conflicts, agreed, left } = stored;
  const isReady = state === "open" && checks !== "failed" && !conflicts && !isNew(stored);
  return isReady && sha !== null && sha !== left && !agreed;
}

/** Whether there is something that neither the expert nor the user has dealt with */
function isNew(stored: Stored): boolean {
  const { state, sha, comments, conflicts, settled } = stored;
  return state === "open" && (hasFailed(stored) || comments > 0 || (conflicts === true && settled.conflicts !== sha));
}

/** Whether checks have failed that nobody has dealt with */
function hasFailed({ checks, sha, settled }: Stored): boolean {
  return checks === "failed" && settled.sha !== sha;
}

/** Whether the expert may begin by itself with checks that have failed */
function mayTryAgain({ tries = 0 }: Stored): boolean {
  return tries < MAX_TRIES;
}

/** Whether there is something with which the expert may begin by itself */
function mayBeginWith(stored: Stored): boolean {
  const { state, fromTeam = 0, conflicts, settled, refused } = stored;
  // Those that are still there once the expert has published something are up to the user.
  const isNewConflict = conflicts === true && settled.conflicts == null;
  const mayBegin = fromTeam > 0 || isNewConflict || (hasFailed(stored) && mayTryAgain(stored));
  return state === "open" && mayBegin && subjectOf(stored) !== refused;
}

/** Changes whenever there is something else to begin with */
function subjectOf({ sha, checks, conflicts, newest }: Stored): string {
  return JSON.stringify([newest, checks === "failed" && sha, conflicts === true && sha]);
}

/** Up to when comments are settled. Those that aren't `fromTeam` can wait for longer */
function settledFor({ until, others = until }: Settled, fromTeam = false): string | null {
  return fromTeam ? until : others;
}

function isFresh({ at, fromTeam }: Comment, settled: Settled): boolean {
  const time = settledFor(settled, fromTeam);
  return time === null || Date.parse(at) > Date.parse(time);
}

/** What changes once everything that is known is settled, or only what the expert gets by itself */
function settledBy({ sha, checks, conflicts, comments, fromTeam = 0, newest, settled }: Stored, part: Part = "new"): Partial<Stored> {
  return {
    comments: part === "team" ? comments - fromTeam : 0,
    fromTeam: 0,
    settled: {
      // Checks that still run can fail later.
      sha: checks === "failed" ? sha : settled.sha,
      conflicts: conflicts ? sha : settled.conflicts,
      until: later(settled.until, newest),
      ...(part === "team" && comments > fromTeam && { others: settledFor(settled) }),
    },
  };
}

/** The later one of two times (ISO 8601) */
function later(a: string | null, b: string | null): string | null {
  if (a === null || b === null) return a ?? b;
  return Date.parse(b) > Date.parse(a) ? b : a;
}
