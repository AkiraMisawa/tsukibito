import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import { localDay, TIME_PATTERN } from "../shared/days.ts";
import { efforts } from "../shared/effort.ts";
import type { Problem } from "../shared/problems.ts";
import type {
  FileWatch,
  Schedule,
  TriggerDraft,
  TriggerRun,
  Triggers as TriggerList,
} from "../shared/triggers.ts";
import { toProblem, UserError } from "./errors.ts";
import { expandHome, readIfExists, writeJson } from "./files.ts";
import { Folders, type Stamps } from "./folders.ts";
import type { TriggerHistory } from "./week.ts";

const CHECK_INTERVAL_MS = 60_000;
const DAYS_PER_WEEK = 7;
/** Of runs that could not start, for the look back over a week */
const MAX_FAILED = 200;

export const triggerSchema = z.strictObject({
  expert: z.string().min(1).describe("Id of the expert"),
  title: z.string().trim().min(1).describe("Short title for the list of requests"),
  message: z
    .string()
    .trim()
    .min(1)
    .describe("What to do each time, with all the background. New files are added to it"),
  when: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("schedule"),
      time: z.string().regex(TIME_PATTERN).describe("Local time as HH:mm"),
      days: z
        .array(z.int().min(0).max(DAYS_PER_WEEK - 1))
        .default([])
        .describe("0 is Sunday. Every day if empty"),
    }),
    z.strictObject({
      kind: z.literal("files"),
      path: z
        .string()
        .trim()
        .min(1)
        .describe(
          "Absolute path, with * and ** if it changes. Best is a file that is written last, or one that marks the end",
        ),
    }),
  ]),
  effort: z.enum(efforts).optional().describe("Only if the usual one of the expert doesn't fit"),
  maxTokens: z.int().min(1000).default(200_000).describe("Limit per run"),
  maxRunsPerDay: z.int().min(1).max(100).default(3),
});

type Stored = TriggerDraft & {
  id: string;
  enabled: boolean;
  /** Up to when scheduled times are dealt with (ISO 8601) */
  handledUntil: string;
  /** The last day with runs, and how many there were */
  runs: { day: string; count: number };
  lastRun: TriggerRun | null;
  /** The runs that could not start, the first one first, and one a day for the same reason. The others are requests */
  failed?: TriggerRun[];
};

type State = { paused: boolean; triggers: Stored[] };

/** Starts a run and returns its conversation. `files` are the new files, if it waits for files. */
export type TriggerStart = (
  trigger: TriggerDraft & { id: string },
  files: string[],
  /** Whether the user started it, and not its time or its files */
  byHand: boolean,
) => Promise<string>;

type Runner = {
  start: TriggerStart;
  /** Whether a run is in progress or waits in line */
  isRunning: (chatId: string) => boolean;
  /** Whether nothing starts in a project for now */
  isPaused: (project: string) => boolean;
};

/**
 * Starts experts at fixed times and when files are complete. Triggers are kept here and not in the
 * folder of the expert: that one can be shared, and a change by someone else must not start work.
 * Checking doesn't involve a model.
 */
export class Triggers {
  readonly #directory: string;
  readonly #runner: Runner;
  readonly #folders = new Folders();
  readonly #starting = new Set<string>();
  /** What the last check found, to notice files that are still being written */
  readonly #found = new Map<string, Stamps>();
  readonly #problems = new Map<string, Problem>();
  #state: State;
  #timer: NodeJS.Timeout | undefined;
  #checking = false;

  constructor(home: string, runner: Runner) {
    this.#directory = join(home, "triggers");
    mkdirSync(this.#directory, { recursive: true });
    this.#runner = runner;
    const saved = readIfExists(this.#listPath);
    this.#state = saved ? JSON.parse(saved) : { paused: false, triggers: [] };
  }

  /** Whether the user has stopped all automatic work */
  get paused(): boolean {
    return this.#state.paused;
  }

  start(): void {
    this.#timer = setInterval(() => void this.check(), CHECK_INTERVAL_MS);
  }

  stop(): void {
    clearInterval(this.#timer);
    this.#folders.stop();
  }

  list(now = new Date()): TriggerList {
    const { paused, triggers } = this.#state;
    return {
      paused,
      triggers: triggers.map(({ handledUntil: _, runs: __, failed: ___, ...trigger }) => {
        const waits = this.#waits(trigger) && !paused && trigger.when.kind === "schedule";
        return {
          ...trigger,
          running: this.#isRunning(trigger),
          nextRun: waits ? nextTime(trigger.when as Schedule, now).toISOString() : null,
          problem: this.#problems.get(trigger.id) ?? null,
        };
      }),
    };
  }

  /** All of them, with the runs that could not start */
  history(): TriggerHistory[] {
    return this.#state.triggers.map(({ id, title, expert, project, when, failed, lastRun }) => {
      return { id, title, expert, project, when, failed: failed ?? (lastRun?.problem ? [lastRun] : []) };
    });
  }

  /** Adds a trigger, or changes the one with the given id. */
  async save(draft: TriggerDraft, enabled: boolean, changedId?: string): Promise<void> {
    if (draft.when.kind === "files" && !isAbsolute(expandHome(draft.when.path))) {
      throw new UserError("trigger-path-relative", draft.when.path);
    }
    const changed = changedId === undefined ? null : this.#get(changedId);
    const { id, runs, lastRun, failed } = changed ?? {
      id: randomUUID(),
      runs: { day: "", count: 0 },
      lastRun: null,
      failed: undefined,
    };
    const saved = { ...draft, id, enabled, handledUntil: "", runs, lastRun, failed };
    await this.#beginNow(saved);
    const { triggers } = this.#state;
    this.#state.triggers = changed
      ? triggers.map((trigger) => (trigger.id === id ? saved : trigger))
      : [...triggers, saved];
    this.#save();
  }

  /** Changes a part of one and leaves the rest as it is. */
  async change(id: string, change: Partial<Pick<Stored, "enabled" | "when">>): Promise<void> {
    const { enabled, ...draft } = { ...this.#get(id), ...change };
    await this.save(draft, enabled, id);
  }

  delete(id: string): void {
    this.#state.triggers = this.#state.triggers.filter((trigger) => trigger.id !== id);
    this.#save();
    rmSync(this.#knownPath(id), { force: true });
  }

  /** What has happened while a project was paused is not made up for. */
  async skip(project: string): Promise<void> {
    await Promise.all(this.#of(project).map((trigger) => this.#beginNow(trigger)));
    this.#save();
  }

  deleteOf(project: string): void {
    for (const { id } of this.#of(project)) this.delete(id);
  }

  /** What happens while all triggers are paused is not made up for later. */
  async pause(paused: boolean): Promise<void> {
    if (!paused) await Promise.all(this.#state.triggers.map((trigger) => this.#beginNow(trigger)));
    this.#state.paused = paused;
    this.#save();
  }

  /** Runs a trigger at once, also if it is switched off or all of them are paused. Limits apply. */
  async runNow(id: string): Promise<void> {
    const trigger = this.#get(id);
    if (this.#isRunning(trigger)) throw new UserError("busy", undefined, 409);
    const files = trigger.when.kind === "files" ? await this.#newestFile(trigger.when) : [];
    await this.#run(trigger, files, new Date(), true);
  }

  /** Runs every trigger that is due. A trigger that missed several times runs once. */
  async check(now = new Date()): Promise<void> {
    if (this.#checking || this.#state.paused) return;
    this.#checking = true;
    try {
      const waiting = this.#state.triggers.filter((trigger) => this.#waits(trigger) && !this.#isRunning(trigger));
      // At the same time, because a folder can take long to answer.
      await Promise.all(waiting.map((trigger) => this.#check(trigger, now)));
    } finally {
      this.#checking = false;
    }
  }

  async #check(trigger: Stored, now: Date): Promise<void> {
    try {
      const files = await this.#due(trigger, now);
      this.#problems.delete(trigger.id);
      if (files) await this.#run(trigger, files, now);
    } catch (error) {
      if (this.#isCurrent(trigger)) this.#problems.set(trigger.id, toProblem(error));
    }
  }

  /** Returns the new files if the trigger is due, and otherwise null. */
  async #due(trigger: Stored, now: Date): Promise<string[] | null> {
    const { id, when } = trigger;
    if (when.kind === "schedule") {
      if (lastTime(when, now) <= new Date(trigger.handledUntil)) return null;
      trigger.handledUntil = now.toISOString();
      return [];
    }

    const before = this.#found.get(id) ?? {};
    const files = await this.#listFiles(when);
    // The user may have changed, deleted or paused it in the meantime.
    if (!this.#isCurrent(trigger) || !this.#waits(trigger) || this.#state.paused) return null;
    this.#found.set(id, files);
    const known = this.#known(id);
    if (!known) {
      writeJson(this.#knownPath(id), files);
      return null;
    }
    const added = Object.keys(files).filter((path) => files[path] !== known[path]);
    // A file is complete when it is the same in two checks. Waits for all, to start only once.
    if (added.length === 0 || added.some((path) => files[path] !== before[path])) return null;
    writeJson(this.#knownPath(id), files);
    return added;
  }

  async #run(trigger: Stored, files: string[], now: Date, byHand = false): Promise<void> {
    const { id, runs, maxRunsPerDay } = trigger;
    const today = localDay(now);
    const count = runs.day === today ? runs.count : 0;
    const at = now.toISOString();
    if (count >= maxRunsPerDay) {
      noteFailed(trigger, { at, problem: { code: "trigger-limit", detail: String(maxRunsPerDay) } });
      return this.#save();
    }

    trigger.runs = { day: today, count: count + 1 };
    this.#starting.add(id);
    try {
      trigger.lastRun = { at, chatId: await this.#runner.start(trigger, files, byHand) };
    } catch (error) {
      noteFailed(trigger, { at, problem: toProblem(error) });
    }
    this.#starting.delete(id);
    this.#save();
  }

  /** Someone else goes on with what a trigger has started. */
  passOn(chatId: string, next: string): void {
    for (const { lastRun } of this.#state.triggers) if (lastRun?.chatId === chatId) lastRun.chatId = next;
    this.#save();
  }

  #of(project: string): Stored[] {
    return this.#state.triggers.filter((trigger) => trigger.project === project);
  }

  /** Whether it starts when its time or its files come */
  #waits({ enabled, project }: Pick<Stored, "enabled" | "project">): boolean {
    return enabled && (project === undefined || !this.#runner.isPaused(project));
  }

  /** Whether it is neither changed nor deleted */
  #isCurrent(trigger: Stored): boolean {
    return this.#state.triggers.includes(trigger);
  }

  #isRunning({ id, lastRun }: Pick<Stored, "id" | "lastRun">): boolean {
    return this.#starting.has(id) || (!!lastRun?.chatId && this.#runner.isRunning(lastRun.chatId));
  }

  /** Times that have passed and files that are there already don't count. */
  async #beginNow(trigger: Stored): Promise<void> {
    trigger.handledUntil = new Date().toISOString();
    this.#problems.delete(trigger.id);
    if (trigger.when.kind !== "files") return;
    try {
      writeJson(this.#knownPath(trigger.id), await this.#listFiles(trigger.when));
    } catch (error) {
      const problem = toProblem(error);
      if (trigger.enabled) this.#problems.set(trigger.id, problem);
      // Which files are there already, the first answer of the folder tells.
      if (problem.code === "trigger-folder-silent") rmSync(this.#knownPath(trigger.id), { force: true });
      // A folder that isn't there yet may still come, and then all of its files are new.
      else writeJson(this.#knownPath(trigger.id), {});
    }
  }

  #listFiles({ path }: FileWatch): Promise<Stamps> {
    return this.#folders.list(expandHome(path));
  }

  async #newestFile(when: FileWatch): Promise<string[]> {
    const changedAt = ([, stamp]: [string, string]) => Number(stamp.split("/")[1]);
    const files = Object.entries(await this.#listFiles(when)).sort((a, b) => changedAt(b) - changedAt(a));
    return files.slice(0, 1).map(([path]) => path);
  }

  /** What the expert is told each time. Undefined if the automatic work is gone */
  messageOf(id: string): string | undefined {
    return this.#state.triggers.find((trigger) => trigger.id === id)?.message;
  }

  #get(id: string): Stored {
    const trigger = this.#state.triggers.find((trigger) => trigger.id === id);
    if (!trigger) throw new UserError("trigger-not-found", undefined, 404);
    return trigger;
  }

  /** null if nobody knows yet which files were there from the beginning */
  #known(id: string): Stamps | null {
    return JSON.parse(readIfExists(this.#knownPath(id)) ?? "null");
  }

  get #listPath(): string {
    return join(this.#directory, "triggers.json");
  }

  /** The files that have been dealt with */
  #knownPath(id: string): string {
    return join(this.#directory, `${id}.files.json`);
  }

  #save(): void {
    writeJson(this.#listPath, this.#state);
  }
}

function noteFailed(trigger: Stored, run: Required<Pick<TriggerRun, "at" | "problem">>): void {
  const { failed = [] } = trigger;
  const isSame = ({ at, problem }: TriggerRun) => {
    return localDay(new Date(at)) === localDay(new Date(run.at)) && problem?.code === run.problem.code;
  };
  trigger.lastRun = run;
  trigger.failed = [...failed.filter((other) => !isSame(other)), run].slice(-MAX_FAILED);
}

/** The last time up to `now` that the schedule names */
function lastTime(schedule: Schedule, now: Date): Date {
  return timesAround(schedule, now).findLast((time) => time <= now)!;
}

function nextTime(schedule: Schedule, now: Date): Date {
  return timesAround(schedule, now).find((time) => time > now)!;
}

/** Every time that the schedule names from a week before to a week after */
function timesAround({ time, days }: Schedule, now: Date): Date[] {
  const [hours, minutes] = time.split(":").map(Number);
  return Array.from({ length: 2 * DAYS_PER_WEEK + 1 }, (_, index) => {
    const day = now.getDate() + index - DAYS_PER_WEEK;
    return new Date(now.getFullYear(), now.getMonth(), day, hours, minutes);
  }).filter((date) => days.length === 0 || days.includes(date.getDay()));
}
