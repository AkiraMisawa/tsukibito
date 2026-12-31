import { z } from "zod";
import { addDays, localDay, minutesOf, TIME_PATTERN, toTime } from "../shared/days.ts";
import { lateTasks, makePlan, plannedAt, putOff, type Plan, type Situation } from "../shared/plan.ts";
import { oneLine } from "../shared/plainText.ts";
import { USUAL_MINUTES, type Task, type TaskDraft, type TaskEdit } from "../shared/tasks.ts";
import { normalize, wordsOf } from "../shared/words.ts";
import { taskChangeSchema, type Tasks } from "./tasks.ts";

/** What the model gets at most. The plan needs none of it, so nothing is lost for the user. */
const MAX_LISTED = 60;
/** What it gets without having asked */
const MAX_GLANCED = 20;
const MEETING_DAYS = 7;
const MAX_MEETINGS = 40;

/** What tsukibito wants to change. Sent with every message, so only what isn't evident is explained */
export const wishSchema = z.strictObject({
  task: z.string().optional().describe("Id, or words from its title or asker. Leave it out to add one"),
  title: z.string().optional(),
  asker: z.string().optional().describe("Who asked the user for it"),
  due: z.string().optional().describe("YYYY-MM-DD or YYYY-MM-DD HH:mm. Empty for none"),
  minutes: z.int().optional().describe("Still needed, if the user has said it"),
  day: z.string().optional().describe("When to do it. Empty lets the plan choose"),
  done: z.boolean().optional(),
  delete: z.boolean().optional(),
});
type Wish = z.infer<typeof wishSchema>;
type Change = z.infer<typeof taskChangeSchema>;

type Sources = {
  tasks: Tasks;
  /** What the plan is made for */
  situation: () => Promise<Situation>;
  /** Ends the work of an expert on a task */
  leave: (id: string) => Promise<void>;
};

/** Lets tsukibito see and change what the user has to do. The plan is calculated as on the screen. */
export class TaskDesk {
  readonly #from: Sources;

  constructor(sources: Sources) {
    this.#from = sources;
  }

  /** The open tasks in short, for a conversation that begins. What is due first comes first. */
  glance(): string[] {
    const open = this.#open();
    const listed = open.toSorted((a, b) => dueOf(a).localeCompare(dueOf(b))).slice(0, MAX_GLANCED);
    if (listed.length === 0) return [];
    const more = open.length > listed.length ? `, ${listed.length} of ${open.length}` : "";
    return [
      `Open tasks of the user by now${more}: id | title | who asked | due`,
      ...listed.map((task) => [shortId(task.id), oneLine(task.title), oneLine(task.asker), dueOf(task, "")].join(" | ")),
    ];
  }

  /** Everything that is open, what the plan makes of it, and the meetings of the next days */
  async look(): Promise<string> {
    const situation = await this.#from.situation();
    const open = this.#open();
    const plan = makePlan(open, situation);
    const listed = open.toSorted(byPlace(plan)).slice(0, MAX_LISTED);
    return [
      ...describeTasks(listed, plan, situation.now),
      ...(open.length > listed.length ? [`${open.length - listed.length} more, planned later`] : []),
      ...describeDay(plan, situation.now),
      ...describeMeetings(situation),
    ].join("\n");
  }

  /** All that is known about a task, also what was written about it */
  read(id: string): string {
    const { title, asker, due, dueTime, minutes, day, doneAt, source } = this.#from.tasks.get(id);
    const known = { id: shortId(id), title, asker, due, dueTime, minutes, day, doneAt, source };
    return JSON.stringify(known, (_, value: unknown) => (value === null || value === "" ? undefined : value));
  }

  /** Changes everything or nothing. `project` is where new tasks belong. */
  async change(wishes: Wish[], project: string | null): Promise<{ text: string; edits: TaskEdit[] }> {
    const { tasks, leave } = this.#from;
    const situation = await this.#from.situation();
    const planBefore = makePlan(this.#open(), situation);
    // Throws before anything has changed.
    const steps = wishes.map((wish) => {
      const task = wish.task === undefined ? null : this.#find(wish.task);
      return { task, wish, change: readChange(wish, task) };
    });
    const ids = steps.flatMap(({ task }) => task?.id ?? []);
    if (new Set(ids).size < ids.length) throw new Error("Name each task only once");

    const changed: Omit<TaskEdit, "planned">[] = [];
    for (const { task, wish, change } of steps) {
      if (!task) {
        const id = tasks.add({ ...EMPTY, project, ...change } as TaskDraft);
        changed.push({ before: null, after: structuredClone(tasks.get(id)) });
        continue;
      }
      if (wish.done || wish.delete) await leave(task.id);
      const before = structuredClone(tasks.get(task.id));
      if (wish.delete) tasks.delete(task.id);
      else tasks.change(task.id, change);
      changed.push({ before, after: wish.delete ? null : structuredClone(tasks.get(task.id)) });
    }

    const plan = makePlan(this.#open(), situation);
    const edits = changed.map(({ before, after }) => ({
      ...{ before, after },
      planned: { before: plannedAt(before, planBefore), after: plannedAt(after, plan) },
    }));
    const left = edits.flatMap(({ after }) => (after && !after.doneAt ? [after.id] : []));
    const text = [
      "Done. The user sees each change with a button to undo it",
      ...describeTasks(this.#open().filter(({ id }) => left.includes(id)), plan, situation.now),
      ...describeDay(plan, situation.now),
    ].join("\n");
    return { text, edits };
  }

  #open(): Task[] {
    return this.#from.tasks.list().tasks.filter(({ doneAt }) => !doneAt);
  }

  /** Throws if it isn't clear which one is meant, because only the user can say that. */
  #find(name: string): Task {
    const byId = this.#from.tasks.list().tasks.filter(({ id }) => shortId(id) === name || id === name);
    if (byId.length === 1) return byId[0]!;
    const words = wordsOf(name);
    const found = this.#open().filter(({ title, asker }) => {
      const text = normalize(`${title} ${asker}`);
      return words.length > 0 && words.every((word) => text.includes(word));
    });
    if (found.length === 1) return found[0]!;
    if (found.length === 0) throw new Error(`Nothing was changed. No open task has the words "${name}"`);
    const list = found.map(({ id, title, asker }) => `${shortId(id)} ${oneLine(title)} (${asker})`);
    throw new Error(`Nothing was changed. "${name}" can be any of these. Ask the user:\n${list.join("\n")}`);
  }
}

const EMPTY = {
  ...{ asker: "", due: null, dueTime: null, minutes: USUAL_MINUTES },
  ...{ start: null, day: null, source: "" },
};

/** Enough to tell the tasks of one user apart, and much shorter for the model */
const shortId = (id: string) => id.slice(0, 8);
/** `never` comes after every day. */
const dueOf = ({ due, dueTime }: Task, never = "none") => (due ? [due, dueTime].filter(Boolean).join(" ") : never);

function readChange({ task: _, due, day, delete: isGone, ...rest }: Wish, task: Task | null): Change {
  if (!task && !rest.title) throw new Error("A new task needs a title");
  if (!task && (rest.done !== undefined || isGone)) throw new Error("Say which task is meant");
  const change: Change = { ...rest };
  if (due !== undefined) [change.due, change.dueTime] = readDue(due);
  if (day !== undefined) {
    change.day = day || null;
    // What the user has said about the due date counts more.
    if (day && task) Object.assign(change, { ...putOff(task, day), ...(due !== undefined && { due: change.due, dueTime: change.dueTime }) });
  }
  const read = taskChangeSchema.safeParse(change);
  if (!read.success) throw new Error(`Nothing was changed. ${z.prettifyError(read.error)}`);
  return read.data;
}

function readDue(text: string): [day: string | null, time: string | null] {
  if (!text) return [null, null];
  const [day = "", time = null] = text.split(/[ T]/);
  if (time !== null && !TIME_PATTERN.test(time)) throw new Error("Nothing was changed. Write a time as HH:mm");
  return [day, time];
}

/** Those that come first in the plan, and at the end those without a time */
function byPlace(plan: Plan): (a: Task, b: Task) => number {
  const order = new Map<string, number>();
  for (const { blocks } of plan.days) {
    for (const { task } of blocks) if (!order.has(task.id)) order.set(task.id, order.size);
  }
  return (a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity) || 0;
}

function describeTasks(tasks: Task[], plan: Plan, now: Date): string[] {
  if (tasks.length === 0) return [];
  const late = new Set([...lateTasks(plan, tasks, now)].map(({ id }) => id));
  return [
    "Open tasks: id | title | who asked | due | minutes left | begins in the plan",
    ...tasks.map((task) => {
      const { id, title, asker, minutes, help } = task;
      const begin = plannedAt(task, plan);
      const place = begin ? `${begin.day} ${toTime(begin.at)}` : "no time found";
      const notes = [late.has(id) && "too late", help && !help.minutes && "an expert is at work"];
      const cells = [shortId(id), oneLine(title), asker, dueOf(task, ""), minutes];
      return [...cells, [place, ...notes].filter(Boolean).join(", ")].join(" | ");
    }),
  ];
}

/** Where the day stands, which the model couldn't work out reliably */
function describeDay({ days, shortage }: Plan, now: Date): string[] {
  const today = localDay(now);
  const weekday = now.toLocaleDateString("en", { weekday: "long" });
  const end = days.find(({ day }) => day === today)?.blocks.at(-1)?.to;
  return [
    `Now it is ${weekday}, ${today} ${toTime(minutesOf(now))}. ${end ? `The tasks for today end at ${toTime(end)}` : "Nothing is left for today"}`,
    ...(shortage
      ? [`${shortage.minutes} minutes are missing until ${shortage.due} ${shortage.dueTime ?? ""}`.trim()]
      : ["Everything can be done in time"]),
  ];
}

function describeMeetings({ meetings, now }: Situation): string[] {
  const today = localDay(now);
  const last = addDays(today, MEETING_DAYS - 1);
  const next = meetings
    .filter(({ day }) => day >= today && day <= last)
    .sort((a, b) => a.day.localeCompare(b.day) || a.from - b.from);
  if (next.length === 0) return [];
  const lines = next.slice(0, MAX_MEETINGS).map(({ day, from, to, title, allDay }) => {
    return `${day} ${allDay ? "all day" : `${toTime(from)}-${toTime(to)}`} ${oneLine(title)}`;
  });
  return [`Meetings until ${last}:`, ...lines];
}
