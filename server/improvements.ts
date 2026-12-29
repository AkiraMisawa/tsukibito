import type { Improvement, ImprovementAnswer, Wanted } from "../shared/improvements.ts";
import type { CommandRun } from "./engine.ts";
import { readIfExists, writeJson } from "./files.ts";
import { whereRun, type OpenCopy } from "./openCopies.ts";
import { USUAL_PROGRAMS } from "./programs.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
/** So many requests within so many days make it worth a question. */
const ENOUGH = 3;
const COUNTED_MS = 7 * DAY_MS;
/** A command that has to run outside each time is recognized for so long. */
const KEPT_MS = 90 * DAY_MS;
/** Characters at the end of an output, where the reason stands */
const REASON_LENGTH = 10_000;
/** An error can stand a few lines below the call that has caused it. */
const LINES_ABOVE = 3;

const CODES: [string, RegExp][] = [
  ["EPERM", /\bEPERM\b|operation not permitted/i],
  ["EACCES", /\bEACCES\b|permission denied/i],
  ["EROFS", /\bEROFS\b|read-only file system/i],
];
/** What users decide themselves isn't here: which folders can be read, and which sites can be reached. */
const WANTED: [Wanted, RegExp][] = [
  ["listen", /\b(?:listen|bind)\b/i],
  ["connect", /\bconnect\b.*(?:\b127\.0\.0\.1|::1|\blocalhost\b)/i],
  ["write", /\bEROFS\b|read-only file system|\b(?:mkdir|mkdtemp|mktemp|touch|rename|unlink|symlink|copyfile)\b|\b(?:create|write)\b/i],
  ["start", /\b(?:spawn|exec|execve|fork)\b/i],
];
const OTHER_THINGS = /\b(?:open|scandir|stat|lstat|access|connect|getaddrinfo)\b/i;

const SYSTEMS: Partial<Record<NodeJS.Platform, Improvement["system"]>> = { darwin: "macOS", win32: "Windows" };

/** `command` and `place` stay on this computer. They only tell when the same thing happens again. */
type Seen = {
  id: string;
  chat: string;
  place: string;
  command: string;
  at: string;
  wanted: Wanted | null;
  program: string | null;
  code: string | null;
  outside: boolean;
};

type Saved = { seen: Seen[]; answers: Record<string, { answer: ImprovementAnswer; at: string }> };

/**
 * Counts what the sandbox stops in one request after the other. What has helped an expert is in
 * `Solutions`. This is about what the app itself could do better.
 */
export class Improvements {
  readonly #path: string;
  /** Whether the user lets a command leave the sandbox for good. Then it bothers nobody. */
  readonly #isAllowed: (command: string, place: string) => boolean;
  #saved: Saved;

  constructor(path: string, isAllowed: (command: string, place: string) => boolean) {
    this.#path = path;
    this.#isAllowed = isAllowed;
    this.#saved = JSON.parse(readIfExists(path) ?? '{"seen":[],"answers":{}}');
  }

  /** What came back often enough, and the user hasn't answered since. `expert` is who works on the app. */
  list(expert: string | undefined): Improvement[] {
    if (expert === undefined) return [];
    const oldest = new Date(Date.now() - COUNTED_MS).toISOString();
    const counted = this.#saved.seen.filter(({ id, at }) => {
      const { answer, at: answered = "" } = this.#saved.answers[id] ?? {};
      return answer !== "never" && at > answered && at >= oldest;
    });
    return [...Map.groupBy(counted, ({ id }) => id)].flatMap(([id, seen]) => {
      const requests = new Set(seen.map(({ chat }) => chat)).size;
      if (requests < ENOUGH) return [];
      return {
        ...{ id, wanted: seen[0]!.wanted, requests, expert, since: seen[0]!.at },
        programs: known(seen.map(({ program }) => program)),
        codes: known(seen.map(({ code }) => code)),
        repositories: new Set(seen.map(({ place }) => place)).size,
        outside: seen.some(({ outside }) => outside),
        system: SYSTEMS[process.platform] ?? "Linux",
      };
    });
  }

  answer(id: string, answer: ImprovementAnswer): void {
    this.#saved.answers[id] = { answer, at: new Date().toISOString() };
    this.#save();
  }

  /** Called when the sandbox has stopped a command and its SDK doesn't say more. */
  stopped(chat: string, command: string, copies: OpenCopy[]): void {
    this.#see(chat, command, copies, { wanted: null, code: null });
  }

  /** Called when a command has ended. */
  note(chat: string, run: CommandRun, copies: OpenCopy[]): void {
    if (run.sandboxed && run.exitCode !== 0) {
      const found = readDenial(run.output, copies);
      if (found) this.#see(chat, run.command, copies, found);
    } else if (!run.sandboxed && run.exitCode === 0) {
      this.#leave(chat, run.command, copies);
    }
  }

  /** What was stopped before ran outside of the sandbox, in this request or in a later one. */
  #leave(chat: string, command: string, copies: OpenCopy[]): void {
    const { command: text, copy } = whereRun(command, copies) ?? {};
    const before = this.#saved.seen.findLast((one) => one.place === copy?.place && one.command === text);
    if (!before || this.#isAllowed(before.command, before.place)) return;
    const { id, wanted, program, code } = before;
    this.#add({ id, chat, place: before.place, command: before.command, wanted, program, code, outside: true });
  }

  #see(chat: string, command: string, copies: OpenCopy[], { wanted, code }: Pick<Seen, "wanted" | "code">): void {
    const { command: text, copy } = whereRun(command, copies) ?? {};
    if (!text || !copy) return;
    const program = programOf(text);
    const id = wanted ?? program;
    if (id) this.#add({ id, chat, place: copy.place, command: text, wanted, program, code, outside: false });
  }

  /** Adds it once for each request. */
  #add(one: Omit<Seen, "at">): void {
    const oldest = new Date(Date.now() - KEPT_MS).toISOString();
    const isSame = (other: Seen) => other.id === one.id && other.chat === one.chat && other.command === one.command;
    const before = this.#saved.seen.find(isSame);
    if (before && (before.outside || !one.outside)) return;
    const others = this.#saved.seen.filter((other) => other !== before && other.at >= oldest);
    this.#saved.seen = [...others, { ...one, at: new Date().toISOString() }];
    this.#save();
  }

  #save(): void {
    writeJson(this.#path, this.#saved);
  }
}

/** What the sandbox didn't let a command do, or null if its output tells of nothing like that */
function readDenial(output: string, copies: OpenCopy[]): Pick<Seen, "wanted" | "code"> | null {
  const lines = output.slice(-REASON_LENGTH).split("\n");
  for (const [index, line] of lines.entries()) {
    const code = CODES.find(([, says]) => says.test(line))?.[0];
    // What is closed in the copy itself has nothing to do with the sandbox.
    if (!code || copies.some(({ directory }) => line.includes(directory))) continue;
    for (const text of [line, ...lines.slice(Math.max(0, index - LINES_ABOVE), index).toReversed()]) {
      const wanted = WANTED.find(([, says]) => says.test(text))?.[0];
      if (wanted) return { wanted, code };
      if (OTHER_THINGS.test(text)) return null;
    }
    return { wanted: null, code };
  }
  return null;
}

/** The program that a command starts, if everybody knows it */
function programOf(command: string): string | null {
  const first = command.split(/\s+/).find((word) => !/^\w+=/.test(word)) ?? "";
  return USUAL_PROGRAMS.includes(first) ? first : null;
}

const known = (found: (string | null)[]): string[] => [...new Set(found.filter((one) => one !== null))].sort();
