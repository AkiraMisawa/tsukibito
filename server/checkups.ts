import { dirname } from "node:path/posix";
import type { FileChange } from "../shared/chat.ts";
import type { Checkup, Reason } from "../shared/checkups.ts";
import type { ProposalAnswer } from "../shared/improvements.ts";
import { readIfExists, writeJson } from "./files.ts";
import { USUAL_FOR } from "./programs.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Requests are forgotten after so long. */
const KEPT_MS = 90 * DAY_MS;
/** So many requests in a row show how it usually goes. */
const IN_A_ROW = 3;
/** What can be bad luck once has to happen in so many requests within so many days. */
const NO_CHANCE = 2;
const COUNTED_MS = 30 * DAY_MS;
/** Seconds that are long for one change in any case, and those below which nobody minds */
const LONG = 5 * 60;
const SHORT = 60;
/** What takes so many times as long is worth a question. */
const MUCH_LONGER = 2;
/** With so many of them side by side, one more is usual. */
const MANY_PARTS = 2;
/** They only say which versions belong to a project, or are there for tests to read. */
const NO_PARTS = /lock|(?:^|\/)(?:tests?|fixtures|testdata|examples?|samples?)\//i;

/** What the last change of a request showed about the verification */
type Seen = {
  place: string;
  name: string;
  chat: string;
  expert: string;
  project: string | null;
  at: string;
  /** "passed" if everything was verified, "untested" if nothing was */
  standing: "passed" | "partly" | "untested";
  /** What verifying it took. null if the app doesn't know */
  seconds: number | null;
  unsteady: string[];
  /** Files that show a new part of the repository */
  parts: string[];
  /** Whether checks on GitHub have found what nobody had here */
  missed: boolean;
};
type Answered = { answer: ProposalAnswer; at: string; seconds: number | null };
type Saved = { seen: Seen[]; answers: Record<string, Answered> };

/**
 * Notices from what happens anyway, and without a model, when the verification of a repository
 * is worth another look: it misses something, can't be relied on, takes long, or there is none.
 */
export class Checkups {
  readonly #path: string;
  #saved: Saved;

  constructor(path: string) {
    this.#path = path;
    this.#saved = JSON.parse(readIfExists(path) ?? '{"seen":[],"answers":{}}');
  }

  /** The repositories with a reason. `canDo` tells whether an expert is still there, and in the project. */
  list(canDo: (expert: string, project: string | null) => boolean): Checkup[] {
    return [...Map.groupBy(this.#saved.seen, ({ place }) => place)].flatMap(([place, seen]) => {
      const last = seen.findLast(({ expert, project }) => canDo(expert, project));
      const reasons = this.#reasonsFor(place, seen);
      return last && reasons.length > 0 ? { place, name: last.name, reasons, expert: last.expert, project: last.project } : [];
    });
  }

  answer(place: string, answer: ProposalAnswer): void {
    const seconds = usualTime(this.#saved.seen.filter((one) => one.place === place));
    this.#saved.answers[place] = { answer, at: new Date().toISOString(), seconds };
    this.#save();
  }

  /** Called when the user gets to see a change. Of each request, only the last one counts. */
  note(change: Omit<Seen, "at" | "missed">): void {
    const before = this.#find(change.chat, change.place);
    const oldest = new Date(Date.now() - KEPT_MS).toISOString();
    const others = this.#saved.seen.filter((one) => one !== before && one.at >= oldest);
    const both = (a: string[], b: string[] = []) => [...new Set([...b, ...a])];
    this.#saved.seen = [
      ...others,
      {
        ...change,
        at: new Date().toISOString(),
        unsteady: both(change.unsteady, before?.unsteady),
        parts: both(change.parts, before?.parts),
        missed: before?.missed ?? false,
      },
    ];
    this.#save();
  }

  /** Called when checks on GitHub have failed. */
  failed(chat: string, place: string): void {
    const one = this.#find(chat, place);
    if (one?.standing !== "passed" || one.missed) return;
    one.missed = true;
    this.#save();
  }

  #reasonsFor(place: string, all: Seen[]): Reason[] {
    const answered = this.#saved.answers[place];
    if (answered?.answer === "never") return [];
    const seen = all.filter(({ at }) => !answered || at > answered.at);
    const counted = new Date(Date.now() - COUNTED_MS).toISOString();
    const recent = seen.filter(({ at }) => at >= counted);
    const missed = recent.filter((one) => one.missed).length;
    const unsteady = recent.filter((one) => one.unsteady.length > 0);
    const files = [...new Set(recent.flatMap(({ parts }) => parts))];
    const last = seen.slice(-IN_A_ROW);
    const slow = last.length < IN_A_ROW ? null : slowness(all, answered?.seconds ?? null);
    return [
      ...(missed >= NO_CHANCE ? [{ kind: "missed" as const, requests: missed }] : []),
      ...(unsteady.length >= NO_CHANCE
        ? [{ kind: "unsteady" as const, commands: [...new Set(unsteady.flatMap((one) => one.unsteady))] }]
        : []),
      ...(last.length === IN_A_ROW && last.every(({ standing }) => standing === "untested")
        ? [{ kind: "untested" as const, requests: IN_A_ROW }]
        : []),
      ...(files.length > 0 ? [{ kind: "grown" as const, files }] : []),
      ...(slow ? [{ kind: "slow" as const, ...slow }] : []),
    ];
  }

  #find(chat: string, place: string): Seen | undefined {
    return this.#saved.seen.find((one) => one.chat === chat && one.place === place);
  }

  #save(): void {
    writeJson(this.#path, this.#saved);
  }
}

/** The files of a change that show a new part of its repository. `all` are the files that it has with the change. */
export function newParts(files: FileChange[], all: string[]): string[] {
  const kindOf = (path: string) => USUAL_FOR.findIndex(([shows]) => shows.test(path.slice(path.lastIndexOf("/") + 1)));
  const added = files.filter(({ path, state }) => !NO_PARTS.test(path) && state === "added" && kindOf(path) !== -1);
  return added.flatMap(({ path }) => {
    const folder = dirname(path);
    const beside = all.filter((other) => other !== path && kindOf(other) === kindOf(path));
    const isUsual =
      beside.some((other) => dirname(other) === folder) ||
      beside.filter((other) => dirname(dirname(other)) === dirname(folder)).length >= MANY_PARTS;
    return isUsual ? [] : path;
  });
}

/** What verifying usually took in the last requests, or null if that isn't known */
function usualTime(seen: Seen[]): number | null {
  const times = seen.flatMap(({ seconds }) => seconds ?? []).slice(-IN_A_ROW);
  return times.length < IN_A_ROW ? null : times.toSorted((a, b) => a - b)[Math.floor(IN_A_ROW / 2)]!;
}

/** What verifying takes if that is long, or much longer than before. `known` is what the user has heard. */
function slowness(all: Seen[], known: number | null): { seconds: number; before?: number } | null {
  const timed = all.filter(({ seconds }) => seconds !== null);
  const seconds = usualTime(timed);
  if (seconds === null || seconds < SHORT || seconds < (known ?? 0) * MUCH_LONGER) return null;
  const before = usualTime(timed.slice(0, -IN_A_ROW));
  if (before !== null && seconds >= before * MUCH_LONGER) return { seconds, before };
  return seconds >= LONG ? { seconds } : null;
}
