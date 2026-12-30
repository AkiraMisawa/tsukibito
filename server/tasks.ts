import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
import { isDay, TIME_PATTERN } from "../shared/days.ts";
import {
  isSameTask,
  taskModes,
  type Task,
  type TaskDraft,
  type TaskEdit,
  type TaskList,
  type TaskMode,
} from "../shared/tasks.ts";
import { UserError } from "./errors.ts";
import { readIfExists, writeJson } from "./files.ts";

/** How long a finished task is still listed with the open ones */
const RECENT_MS = 7 * 24 * 60 * 60_000;
const MAX_MINUTES = 100 * 60;
const MAX_NAME_LENGTH = 80;
const MAX_SOURCE_LENGTH = 20_000;
const MAX_REPLY_LENGTH = 20_000;
/** How long the user needs to check what an expert has done */
const CHECK_MINUTES = 15;

const day = z.string().refine(isDay);

const reply = z.string().max(MAX_REPLY_LENGTH);

const fields = {
  title: z.string().trim().min(1),
  // It becomes a part of the instructions for an expert, and can come from any message.
  asker: z.string().transform((name) => name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LENGTH)),
  due: day.nullable(),
  dueTime: z.string().regex(TIME_PATTERN).nullable(),
  minutes: z.int().min(5).max(MAX_MINUTES),
  start: day.nullable(),
  day: day.nullable(),
  project: z.string().min(1).nullable(),
  source: z.string().max(MAX_SOURCE_LENGTH),
  // Only for taking back what has removed it.
  help: z
    .strictObject({
      request: z.string().min(1),
      reply: reply.optional(),
      minutes: z.int().positive().optional(),
    })
    .optional(),
};

export const taskSchema = z.strictObject(fields);
/** `done` finishes the task, or opens it again. `reply` is what the user has made of the reply. */
export const taskChangeSchema = z.strictObject({ ...fields, reply, done: z.boolean() }).partial();
const whole = z.strictObject({ ...fields, id: z.string(), createdAt: z.string(), doneAt: z.string().nullable() });
/** What the user takes back */
export const editSchema = z.object({ before: whole.nullable(), after: whole.nullable() });
export const dayOffSchema = z.strictObject({ day, off: z.boolean() });
export const taskModeSchema = z.strictObject({ mode: z.enum(taskModes) });
export const helperSchema = z.strictObject({ expert: z.string(), starts: z.boolean() });

/** Whether experts may begin with tasks is decided per computer, so it isn't in the settings. */
type Saved = TaskList & { modes: Record<string, TaskMode> };

/** Keeps what the user has to do in one file. No model is involved. */
export class Tasks {
  readonly #path: string;
  readonly #list: Saved;

  constructor(home: string) {
    this.#path = join(home, "tasks.json");
    const saved = JSON.parse(readIfExists(this.#path) ?? "{}");
    this.#list = { tasks: [], daysOff: [], modes: {}, ...saved };
  }

  /** Everything, however long ago it was finished */
  get all(): readonly Task[] {
    return this.#list.tasks;
  }

  /** What is open, and what was finished in the last days */
  list(now = Date.now()): Saved {
    const isRecent = ({ doneAt }: Task) => !doneAt || now - Date.parse(doneAt) < RECENT_MS;
    return { ...this.#list, tasks: this.#list.tasks.filter(isRecent) };
  }

  /** Everything that was ever finished, the latest first */
  finished(): Task[] {
    const done = this.#list.tasks.filter(({ doneAt }) => doneAt);
    return done.sort((a, b) => b.doneAt!.localeCompare(a.doneAt!));
  }

  get(id: string): Task {
    const task = this.#list.tasks.find((task) => task.id === id);
    if (!task) throw new UserError("task-not-found", undefined, 404);
    return task;
  }

  /** The task that an expert does with a request */
  ofRequest(request: string): Task | undefined {
    return this.#list.tasks.find(({ help }) => help?.request === request);
  }

  modeOf(expert: string): TaskMode {
    return this.#list.modes[expert] ?? "ask";
  }

  setMode(expert: string, mode: TaskMode): void {
    this.#list.modes[expert] = mode;
    this.#save();
  }

  /** Returns the id. */
  add(draft: TaskDraft): string {
    const id = randomUUID();
    this.#list.tasks.push({ ...draft, id, createdAt: new Date().toISOString(), doneAt: null });
    this.#save();
    return id;
  }

  change(id: string, { done, reply, ...change }: z.infer<typeof taskChangeSchema>): void {
    const task = this.get(id);
    Object.assign(task, change);
    if (reply !== undefined && task.help) task.help.reply = reply;
    if (done !== undefined) task.doneAt = done ? new Date().toISOString() : null;
    this.#save();
  }

  /** Notes which request does the task. What another one has prepared for it is out of date. */
  handOver(id: string, request: string): void {
    this.takeBack(id);
    this.get(id).help = { request };
    this.#save();
  }

  /** Someone else goes on with the request. */
  passOn(request: string, next: string): void {
    const task = this.ofRequest(request);
    if (!task?.help) return;
    task.help.request = next;
    this.#save();
  }

  /** The user does it without an expert, and needs the time for that again. */
  takeBack(id: string): void {
    const task = this.get(id);
    task.minutes = task.help?.minutes ?? task.minutes;
    delete task.help;
    this.#save();
  }

  /** Called when a request is done. From then on, the user only has to check the result. */
  prepare(request: string, reply?: string): void {
    const task = this.ofRequest(request);
    if (!task?.help) return;
    if (task.help.minutes === undefined) {
      task.help.minutes = task.minutes;
      task.minutes = Math.min(task.minutes, CHECK_MINUTES);
    }
    if (reply !== undefined) task.help.reply = reply;
    this.#save();
  }

  delete(id: string): void {
    this.#list.tasks = this.#list.tasks.filter((task) => task.id !== id);
    this.#save();
  }

  /** Makes a task as it was before an edit, unless it was changed again since. */
  undo({ before, after }: Pick<TaskEdit, "before" | "after">): void {
    const { tasks } = this.#list;
    const at = tasks.findIndex(({ id }) => id === (after ?? before)?.id);
    if (!isSameTask(tasks[at] ?? null, after)) throw new UserError("task-changed", undefined, 409);
    const others = at === -1 ? tasks : tasks.toSpliced(at, 1);
    this.#list.tasks = before ? others.toSpliced(at === -1 ? others.length : at, 0, before) : others;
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
