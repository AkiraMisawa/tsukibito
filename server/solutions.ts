import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { isDeepStrictEqual } from "node:util";
import type { Target } from "../shared/permissions.ts";
import type { Solution, Way } from "../shared/solutions.ts";
import type { CommandRun } from "./engine.ts";
import { readIfExists, writeJson } from "./files.ts";
import { whereRun, type OpenCopy } from "./openCopies.ts";
import { findSecrets } from "./secretText.ts";
import { hidesResult } from "./testRuns.ts";

/** What nobody has needed for so long goes away. */
const KEPT_MS = 90 * 24 * 60 * 60 * 1000;
/** So many for each repository, those that helped last. Experts get them with every copy. */
const MOST = 10;
/** Longer commands aren't worth telling everybody. */
const LONGEST = 300;
/** Characters at the end of an output, where the reason stands */
const REASON_LENGTH = 10_000;
/** What programs say when they mustn't, or don't reach anybody */
const STOPPED =
  /\b(?:EPERM|EACCES|EROFS|ENOTFOUND|EAI_AGAIN)\b|not permitted|permission denied|read-only file system|could not resolve|name resolution|name or service not known|blocked by|tunnel failed/i;
/** What is hidden looks as if it weren't there. Node.js also says so of a folder that it can't make. */
const MISSING = /ENOENT|no such file|cannot find|not found/i;
const NOT_MADE = /ENOENT.*, mkdir '/;
/** How a shell says that it couldn't start a program */
const NOT_STARTED = [126, 127];
/** Commands that are there to test something */
const TESTS = /\b(?:tests?|specs?|check|lint|typecheck|verify|pytest|jest|vitest|tox)\b/i;
/** A command with one of these does nothing. */
const ONLY_SHOWS = /\s--?(?:h|help|version|dry-run)\b/;

/** A command that the sandbox has stopped, and what was opened for the commands since then */
type Stopped = { place: string; command: string; opened: { kind: "folder" | "site"; target: string }[] };

/**
 * What has helped when the sandbox stopped a command, by repository. It is of this computer, because
 * the next one has its programs elsewhere. The app sees by itself what has helped: the same thing
 * was stopped first, and then ended well, or other commands have tested the change.
 */
export class Solutions {
  readonly #path: string;
  /** Whether the user has allowed something for good. Then nobody has to ask for it. */
  readonly #isAllowed: (target: Target) => boolean;
  #saved: Solution[];
  readonly #stopped = new Map<string, Stopped[]>();
  /** Which of them have helped in a conversation, by the ids of both */
  readonly #counted = new Set<string>();

  constructor(path: string, isAllowed: (target: Target) => boolean) {
    this.#path = path;
    this.#isAllowed = isAllowed;
    this.#saved = JSON.parse(readIfExists(path) ?? "[]");
  }

  /** What still helps, the latest first */
  get all(): Solution[] {
    const oldest = new Date(Date.now() - KEPT_MS).toISOString();
    return this.#saved
      .filter((one) => one.last >= oldest && !this.#isSettled(one, one.repository))
      .sort((one, other) => other.last.localeCompare(one.last));
  }

  for(place: string): Solution[] {
    return this.all.filter(({ repository }) => repository === place);
  }

  /** The programs whose folders the app has to open for a repository */
  programsFor(place: string): string[] {
    return this.for(place).flatMap((one) => (one.kind === "program" ? one.program : []));
  }

  /** Called when the app has opened the folders of programs for a conversation. */
  openedPrograms(chatId: string, place: string, programs: string[]): void {
    for (const program of programs) this.#helped(chatId, place, { kind: "program", program });
  }

  /** Called when the commands of a conversation got a folder or a site that an expert has asked for. */
  opened(chatId: string, place: string, opened: Stopped["opened"][number]): void {
    for (const one of this.#stopped.get(chatId) ?? []) if (one.place === place) one.opened.push(opened);
  }

  /** Called when the sandbox has stopped a command. */
  stopped(chatId: string, command: string, copies: OpenCopy[]): void {
    const found = whereRun(command, copies);
    if (!found) return;
    const one = { place: found.copy.place, command: found.command, opened: [] };
    this.#stopped.set(chatId, [...(this.#stopped.get(chatId) ?? []), one]);
  }

  /** Called when a command has ended. */
  note(chatId: string, run: CommandRun, copies: OpenCopy[]): void {
    const found = whereRun(run.command, copies);
    if (!found || ONLY_SHOWS.test(found.command)) return;
    const { command, copy } = found;
    const { place } = copy;
    if (run.exitCode !== 0) {
      if (run.sandboxed && isStopped(run, copy)) this.stopped(chatId, run.command, copies);
      return;
    }
    if (hidesResult(run.command, copies)) return;
    const stopped = this.#stopped.get(chatId) ?? [];
    const [before] = stopped.filter((one) => one.place === place && doesTheSame(command, one.command)).slice(-1);
    if (before) {
      this.#stopped.set(chatId, stopped.filter((one) => one.place !== place || !doesTheSame(command, one.command)));
      const way = wayOf(command, run.sandboxed, before);
      if (way) this.#helped(chatId, place, way);
    }
    for (const one of this.for(place)) {
      const isUsed = one.kind === "instead" ? one.instead === command : one.kind === "outside" && !run.sandboxed && one.command === command;
      if (isUsed) this.#helped(chatId, place, one);
    }
  }

  /** Called when these commands have tested a change. Others that were stopped before were meant to do that. */
  tested(chatId: string, place: string, commands: string[]): void {
    const stopped = this.#stopped.get(chatId) ?? [];
    const isTest = (one: Stopped) => one.place === place && TESTS.test(one.command);
    this.#stopped.set(chatId, stopped.filter((one) => !isTest(one)));
    const instead = commands.join(" && ");
    for (const { command } of stopped.filter(isTest)) {
      if (!commands.includes(command)) this.#helped(chatId, place, { kind: "instead", command, instead });
    }
  }

  /** The user wants it to be gone. It comes back if it helps again. */
  forget(id: string): void {
    this.#save(this.#saved.filter((one) => one.id !== id));
  }

  /** Called when a conversation is deleted. */
  forgetChat(chatId: string): void {
    this.#stopped.delete(chatId);
  }

  /** Keeps a way that has helped, and counts it once for each conversation. */
  #helped(chatId: string, place: string, way: Way): void {
    if (!isWorthKeeping(way) || this.#isSettled(way, place)) return;
    const last = new Date().toISOString();
    const known = this.for(place).find((one) => isDeepStrictEqual(toWay(one), toWay(way)));
    const solution = known ?? { ...toWay(way), id: randomUUID(), repository: place, since: last, last, uses: 0 };
    const key = `${chatId} ${solution.id}`;
    if (this.#counted.has(key)) return;
    this.#counted.add(key);
    const others = this.for(place).filter(({ id }) => id !== solution.id).slice(0, MOST - 1);
    const elsewhere = this.all.filter(({ repository }) => repository !== place);
    this.#save([...elsewhere, ...others, { ...solution, last, uses: solution.uses + 1 }]);
  }

  #isSettled(way: Way, repository: string): boolean {
    if (way.kind === "outside") return this.#isAllowed({ kind: "command", target: way.command, repository });
    if (way.kind === "folder") return this.#isAllowed({ kind: "folder", target: way.target, repository });
    return way.kind === "site" && this.#isAllowed({ kind: "connection", target: way.target, repository });
  }

  #save(solutions: Solution[]): void {
    this.#saved = solutions;
    writeJson(this.#path, solutions);
  }
}

/** What an expert learns with its copy. The app itself opens the folders of programs. */
export function describeSolutions(solutions: Solution[]): string[] {
  const asked = "Get it with ask_for_access";
  const lines = solutions.flatMap((one) => {
    if (one.kind === "program") return [];
    if (one.kind === "instead") return [`- ${one.command}: ${one.instead}`];
    return [`- ${one.command}: ${one.kind === "outside" ? "ran outside of it" : `the ${one.kind} ${one.target}`}. ${asked}`];
  });
  return lines.length > 0 ? [`The sandbox stopped these before. What has helped then:\n${lines.join("\n")}`] : [];
}

/** What was different when a command ended well that the sandbox had stopped before. null if nothing was. */
function wayOf(command: string, isSandboxed: boolean, before: Stopped): Way | null {
  if (!isSandboxed) return { kind: "outside", command };
  const opened = before.opened.at(-1);
  if (opened) return { ...opened, command: before.command };
  return command === before.command ? null : { kind: "instead", command: before.command, instead: command };
}

function isStopped({ output, exitCode }: CommandRun, { directory }: OpenCopy): boolean {
  if (NOT_STARTED.includes(exitCode)) return true;
  // Something in the copy can be missing or closed for many other reasons.
  const lines = output.slice(-REASON_LENGTH).split("\n").filter((line) => !line.includes(directory));
  return lines.some((line) => STOPPED.test(line) || NOT_MADE.test(line) || (MISSING.test(line) && line.includes(homedir())));
}

/** Whether a command does what the other one was meant to do, perhaps with other options, folders or variables */
function doesTheSame(command: string, other: string): boolean {
  const words = wordsOf(command);
  let from = 0;
  return wordsOf(other).every((word) => {
    from = words.indexOf(word, from) + 1;
    return from > 0;
  });
}

function wordsOf(command: string): string[] {
  const words = command.replace(/["']/g, "").split(/\s+/).filter((word) => !/^(?:\w+=|-)/.test(word));
  return words.flatMap((word, index) => {
    if (!/^[~$/]/.test(word)) return word;
    // Another place for the same program, or for what it writes
    return index === 0 ? word.slice(word.lastIndexOf("/") + 1) : [];
  });
}

/** Without what is counted */
function toWay(way: Way): Way {
  switch (way.kind) {
    case "program":
      return { kind: way.kind, program: way.program };
    case "instead":
      return { kind: way.kind, command: way.command, instead: way.instead };
    case "outside":
      return { kind: way.kind, command: way.command };
    default:
      return { kind: way.kind, command: way.command, target: way.target };
  }
}

/** Others get to see it, so nothing secret may stand in it. */
function isWorthKeeping(way: Way): boolean {
  const texts = Object.values(toWay(way));
  return texts.every((text) => text.length <= LONGEST && !text.includes("\n") && findSecrets(text).length === 0);
}
