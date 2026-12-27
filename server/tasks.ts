import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
import { localDay, TIME_PATTERN, toDate } from "../shared/days.ts";
import type { Task, TaskDraft, TaskList } from "../shared/tasks.ts";
import { UserError } from "./errors.ts";
import { readIfExists, writeJson } from "./files.ts";

/** How long a finished task is still listed with the open ones */
const RECENT_MS = 7 * 24 * 60 * 60_000;
const MAX_MINUTES = 100 * 60;
const MAX_SOURCE_LENGTH = 20_000;

const day = z
  .string()
  .refine((text) => /^\d{4}-\d\d-\d\d$/.test(text) && localDay(toDate(text)) === text);

const fields = {
  title: z.string().trim().min(1),
  asker: z.string().trim(),
  due: day.nullable(),
  dueTime: z.string().regex(TIME_PATTERN).nullable(),
  minutes: z.int().min(5).max(MAX_MINUTES),
  start: day.nullable(),
  day: day.nullable(),
  project: z.string().min(1).nullable(),
  source: z.string().max(MAX_SOURCE_LENGTH),
};

export const taskSchema = z.strictObject(fields);
/** `done` finishes the task, or opens it again. */
export const taskChangeSchema = z.strictObject({ ...fields, done: z.boolean() }).partial();
export const dayOffSchema = z.strictObject({ day, off: z.boolean() });

/** Keeps what the user has to do in one file. No model is involved. */
export class Tasks {
  readonly #path: string;
  readonly #list: TaskList;

  constructor(home: string) {
    this.#path = join(home, "tasks.json");
    this.#list = JSON.parse(readIfExists(this.#path) ?? '{ "tasks": [], "daysOff": [] }');
  }

  /** What is open, and what was finished in the last days */
  list(now = Date.now()): TaskList {
    const isRecent = ({ doneAt }: Task) => !doneAt || now - Date.parse(doneAt) < RECENT_MS;
    return { ...this.#list, tasks: this.#list.tasks.filter(isRecent) };
  }

  /** Everything that was ever finished, the latest first */
  finished(): Task[] {
    const done = this.#list.tasks.filter(({ doneAt }) => doneAt);
    return done.sort((a, b) => b.doneAt!.localeCompare(a.doneAt!));
  }

  /** Returns the id. */
  add(draft: TaskDraft): string {
    const id = randomUUID();
    this.#list.tasks.push({ ...draft, id, createdAt: new Date().toISOString(), doneAt: null });
    this.#save();
    return id;
  }

  change(id: string, { done, ...change }: Partial<TaskDraft> & { done?: boolean }): void {
    const task = this.#list.tasks.find((task) => task.id === id);
    if (!task) throw new UserError("task-not-found", undefined, 404);
    Object.assign(task, change);
    if (done !== undefined) task.doneAt = done ? new Date().toISOString() : null;
    this.#save();
  }

  delete(id: string): void {
    this.#list.tasks = this.#list.tasks.filter((task) => task.id !== id);
    this.#save();
  }

  setDayOff({ day, off }: z.infer<typeof dayOffSchema>): void {
    const others = this.#list.daysOff.filter((other) => other !== day);
    this.#list.daysOff = off ? [...others, day].sort() : others;
    this.#save();
  }

  #save(): void {
    writeJson(this.#path, this.#list);
  }
}
