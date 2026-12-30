import { existsSync, lstatSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Ran } from "../shared/conditions.ts";
import { inCopy, whereRun, type OpenCopy } from "./openCopies.ts";
import { COLOURS, ranNoTest, writtenBy } from "./testOutput.ts";

/** `exitCode` is null if the sandbox has stopped it. `isEmpty` if its output says that no test has run. */
type Run = Omit<Ran, "exitCode"> & { exitCode: number | null; isEmpty: boolean };

/**
 * "outdated" if files have changed since, "hidden" if the exit code doesn't say how it ended, "empty"
 * if no test has run, "no-test" if the command ends well whatever the code does
 */
export type Tried = {
  command: string;
  result: "passed" | "failed" | "outdated" | "hidden" | "empty" | "no-test" | "stopped" | "not-run";
  exitCode?: number;
};

/** A change to a repository. `paths` are the files that it changes in the copy. */
type Change = { copy: OpenCopy; copies: OpenCopy[]; paths: string[] };

/** So many runs of each conversation are kept. */
const LATEST = 200;

/** So many characters of an output are kept, from its end. */
const MOST_OUTPUT = 20_000;

/** Texts for people and pictures, which no program reads. Others, such as .txt, can be data of the tests. */
const NO_CODE = /\.(md|markdown|rst|adoc|png|jpe?g|gif|webp)$/i;

/** Whether a change to these files needs conditions that somebody verifies */
export const needsConditions = (paths: string[]): boolean => !paths.every((path) => NO_CODE.test(path));

/**
 * Which commands have run in a conversation and how they ended, so that nobody has to believe what
 * the expert says about it. Kept in memory: after a restart, the expert runs what it needs again.
 */
export class TestRuns {
  readonly #runs = new Map<string, Run[]>();
  /** The changes that went back to their expert, by conversation and repository */
  readonly #sentBack = new Set<string>();
  /**
   * When a copy got what others have changed, or had changed itself when that was proposed last, by
   * conversation and repository. Once it is published, nothing in the copy is different any more.
   */
  readonly #changedAt = new Map<string, number>();

  note(
    chatId: string,
    { command, exitCode, seconds, output = "" }: Pick<Run, "command" | "exitCode" | "seconds"> & { output?: string },
    copies: OpenCopy[] = [],
    endedAt = Date.now(),
  ): void {
    const place = whereRun(command, copies);
    const written = place ? writtenBy(place.command, place.copy.directory) : "";
    const all = written ? `${output}\n${written}` : output;
    this.#add(chatId, { command, exitCode, endedAt, isEmpty: ranNoTest(all), seconds, ...endOf(all) });
  }

  /** Called when commands can do more than before, so that the same one may end in another way. */
  interrupt(chatId: string, endedAt = Date.now()): void {
    this.#add(chatId, { command: "", exitCode: null, endedAt, isEmpty: false, output: "" });
  }

  #add(chatId: string, run: Run): void {
    this.#runs.set(chatId, [...(this.#runs.get(chatId) ?? []), run].slice(-LATEST));
  }

  /** Called when a copy has got what others have changed. The tests then have to show that both work together. */
  takeIn(chatId: string, place: string): void {
    this.#changedAt.set(`${chatId} ${place}`, Date.now());
  }

  /** Called when a change is proposed. Once it is published, its files don't count as changed any more. */
  propose(chatId: string, change: Change): void {
    this.#changedAt.set(`${chatId} ${change.copy.place}`, this.#lastChange(chatId, change));
  }

  /**
   * What the commands take that verify a change, in seconds, and which of them have ended in two ways:
   * right one after the other, with the same files and nothing else in between.
   */
  measure(chatId: string, change: Change, commands: string[]): { seconds: number | null; unsteady: string[] } {
    const { copy, copies } = change;
    const runs = (this.#runs.get(chatId) ?? []).filter(({ endedAt }) => endedAt >= this.#lastChange(chatId, change));
    const times = commands.map((command) => runs.findLast((run) => ran(run, command, copy, copies))?.seconds);
    const isKnown = times.length > 0 && times.every((seconds) => seconds !== undefined);
    return {
      seconds: isKnown ? Math.round(times.reduce((sum, seconds) => sum + seconds, 0)) : null,
      unsteady: commands.filter((command) =>
        runs.some((run, index) => {
          const next = runs[index + 1];
          const isAgain = next?.command === run.command && ran(run, command, copy, copies);
          return isAgain && run.exitCode !== null && next.exitCode !== null && (run.exitCode === 0) !== (next.exitCode === 0);
        }),
      ),
    };
  }

  /**
   * What is known of the commands that show whether something holds. `changes` are those of all copies,
   * because it can depend on each of them. `run` is missing for a command that hasn't ended by itself.
   */
  find(chatId: string, named: string[], changes: Change[]): { tried: Tried; run?: Ran }[] {
    const runs = this.#runs.get(chatId) ?? [];
    const copies = changes.map(({ copy }) => copy);
    const changedAt = this.lastChange(chatId, changes);
    return [...new Set(named.map((command) => command.trim()))].map((command) => {
      const own = inCopy(command, copies)?.command ?? command;
      const isIt = (one: Run) => one.command.trim() === command || copies.some((copy) => ran(one, own, copy, copies));
      const run = runs.findLast(isIt);
      const tried = judge(own, run, changedAt, copies);
      if (!run || run.exitCode === null) return { tried };
      const { exitCode, endedAt, seconds, output, cut } = run;
      const place = inCopy(run.command, copies);
      const where = copies.length > 1 && place ? { in: place.copy.name } : {};
      return { tried, run: { command: place?.command ?? run.command, ...where, exitCode, endedAt, seconds, output, cut } };
    });
  }

  /** When something in one of the copies was changed last. 0 if nothing was */
  lastChange(chatId: string, changes: Change[]): number {
    return Math.max(0, ...changes.map((change) => this.#lastChange(chatId, change)));
  }

  #lastChange(chatId: string, { copy, paths }: Change): number {
    const known = this.#changedAt.get(`${chatId} ${copy.place}`) ?? 0;
    return Math.max(known, ...paths.map((path) => lastChange(join(copy.directory, path))));
  }

  /** Whether a change that isn't verified goes back to its expert, which happens once for each change. */
  sendsBack(chatId: string, place: string): boolean {
    const id = `${chatId} ${place}`;
    if (this.#sentBack.has(id)) return false;
    this.#sentBack.add(id);
    return true;
  }

  /** Called when the user has seen a change. The next one can go back again. */
  close(chatId: string, place: string): void {
    this.#sentBack.delete(`${chatId} ${place}`);
  }

  forget(chatId: string): void {
    this.#runs.delete(chatId);
    for (const kept of [this.#sentBack, this.#changedAt]) {
      for (const id of kept.keys()) if (id.startsWith(`${chatId} `)) kept.delete(id);
    }
  }
}

/** What the last run of a command says about the files as they are */
function judge(command: string, run: Run | undefined, changedAt: number, copies: OpenCopy[]): Tried {
  if (!run) return { command, result: "not-run" };
  if (run.exitCode === null) return { command, result: "stopped" };
  if (run.endedAt < changedAt) return { command, result: "outdated" };
  if (hidesResult(run.command, copies)) return { command, result: "hidden" };
  if (run.exitCode === 0 && testsNothing(command)) return { command, result: "no-test" };
  if (run.exitCode === 0 && run.isEmpty && isAboutTests(command, run)) return { command, result: "empty" };
  return run.exitCode === 0 ? { command, result: "passed" } : { command, result: "failed", exitCode: run.exitCode };
}

/** The end of an output, from the beginning of a line if it is a part of it */
function endOf(output: string): Pick<Ran, "output" | "cut"> {
  const text = output.replace(COLOURS, "").trim();
  if (text.length <= MOST_OUTPUT) return { output: text };
  const end = text.slice(-MOST_OUTPUT);
  return { output: end.slice(end.indexOf("\n") + 1), cut: true };
}

const PROBLEMS: Record<Exclude<Tried["result"], "passed">, string> = {
  failed: "failed",
  outdated: "ran before the last change of the files",
  hidden: "its exit code says nothing, because of a pipe, a ; or ||. Send long output to a file instead",
  empty: "ran no test at all: none was found or wanted, or all were skipped",
  "no-test": "ends well whatever the code does, so it tests nothing",
  stopped: "was stopped by the sandbox",
  "not-run": "has not run in this copy, or was still running",
};

/** In a line, or null if there is none */
export function describeProblem({ command, result, exitCode }: Tried): string | null {
  if (result === "passed") return null;
  return `- ${command}: ${PROBLEMS[result]}${exitCode === undefined ? "" : ` with exit code ${exitCode}`}`;
}

/**
 * When a file was changed last, also by a new name or by other rights. For one that is gone, that of
 * its folder. Without the fractions of a millisecond, which the clock doesn't have either.
 */
function lastChange(path: string): number {
  return existsSync(path) || path === dirname(path) ? Math.floor(lstatSync(path).ctimeMs) : lastChange(dirname(path));
}

/** Whether this was the command, or a part of it, in this copy. `cd` can have come before if there is no other copy. */
function ran({ command }: Run, wanted: string, copy: OpenCopy, copies: OpenCopy[]): boolean {
  const found = inCopy(command, copies);
  if (found ? found.copy.place !== copy.place : copies.length > 1) return false;
  const text = found?.command ?? command.trim();
  return text === wanted || text.split("&&").some((part) => part.trim() === wanted);
}

/** Commands that end well whatever the code does. `diff` and `grep` aren't, because they can compare. */
const SHOWS =
  /^\(?\s*(?:cat|cd|echo|env(?=\s*$)|file|find|head|less|ls|printenv|printf|pwd|sed -n|sleep|stat|tail|true|type|wc|which|git (?:-[cC] \S+ |-\S+ )*(?:branch|diff|log|ls-files|show|status))(?![\w-])(?!.*\s--(?:exit-code|quiet)\b)/;
const ASKS_PROGRAM = /\s--(?:help|version)\b/;

function testsNothing(command: string): boolean {
  return command.split(/&&|\n/).every((part) => SHOWS.test(part.trim()) || ASKS_PROGRAM.test(part));
}

/** Whether what an output says about tests is about this command, and not about another one that ran with it */
function isAboutTests(command: string, run: Run): boolean {
  const parts = run.command.split("&&").filter((part) => !/^\s*cd\s/.test(part));
  return parts.length === 1 || /test|spec|jest|mocha|playwright/i.test(command);
}

const PIPEFAIL = /^\s*set -\w*o pipefail\s*(?:;|&&|\n)\s*/;

/** Whether a command can end well although a part of it has failed */
export function hidesResult(command: string, copies: OpenCopy[]): boolean {
  const text = inCopy(command, copies)?.command ?? command;
  const plain = text
    .replace(PIPEFAIL, "")
    .replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "x")
    .replace(/&>>?|\d?[<>]&\d?-?/g, " ")
    .replaceAll("&&", " ")
    .trim();
  return PIPEFAIL.test(text) ? /\|\||[;&\n]/.test(plain) : /[|;&\n]/.test(plain);
}
