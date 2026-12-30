import type { ChatSummary } from "./chat.ts";
import { needsUser, stateOf } from "./chatState.ts";
import { addDays, localDay, minutesOf, mondayOf } from "./days.ts";
import { isWorkday, makePlan, nextWorkday, putOff, type Shortage, type Situation } from "./plan.ts";
import type { Task } from "./tasks.ts";
import type { LastWeek } from "./week.ts";

// What tsukibito tells the user at the beginning of a day. It is put together from what the app knows,
// so no model is asked.

/** What it can be about, in this order. The user chooses in the settings */
export const briefParts = ["decisions", "week", "time", "ended", "today"] as const;
export type BriefPart = (typeof briefParts)[number];

/** Conversations and tasks have their ids here, because the screen shows how they stand now. */
export type Brief = {
  /** ISO 8601 */
  at: string;
  parts: BriefPart[];
  /** Conversations that wait for the user */
  decisions: string[];
  /** The questions on cards of those, which the user can answer right there */
  inquiries: string[];
  /** Tasks that should have been done on an earlier day */
  overdue: string[];
  /** The first deadline that can't be met */
  shortage: Shortage | null;
  /** The task that leaves enough time for all others if it is put off to this day */
  canWait: { task: string; day: string } | null;
  /** Requests that have ended without the user having seen it */
  ended: string[];
  /** Requests in progress */
  working: string[];
  /** How many tasks the plan has for the day, and when it ends them, in minutes since midnight */
  tasks: { count: number; end: number } | null;
  meetings: { count: number; first: { title: string; from: number } } | null;
  /** What came of the week before, on the first working day of a week. A brief from before the app told that has none */
  lastWeek?: LastWeek | null;
};

type Known = {
  chats: ChatSummary[];
  tasks: Task[];
  situation: Situation;
  parts: BriefPart[];
  /** Of the week that `weekToTell` names */
  lastWeek: LastWeek | null;
};

/** The first day of the week that the brief looks back on: the one before, on the first working day of a week */
export function weekToTell(situation: Situation): string | null {
  const today = localDay(situation.now);
  const monday = mondayOf(today);
  const before = Array.from({ length: 6 }, (_, count) => addDays(monday, count)).filter((day) => day < today);
  const isFirst = isWorkday(today, situation) && !before.some((day) => isWorkday(day, situation));
  return isFirst ? addDays(monday, -7) : null;
}

export function composeBrief({ chats, tasks, situation, parts, lastWeek }: Known): Brief {
  const { now, meetings } = situation;
  const today = localDay(now);
  const threads = chats.filter(({ request }) => !request?.helps);
  const open = tasks.filter(({ doneAt }) => !doneAt);
  const plan = makePlan(open, situation);
  const blocks = plan.days.find(({ day }) => day === today)?.blocks ?? [];
  const last = blocks.at(-1);
  const next = meetings
    .filter((meeting) => meeting.day === today && !meeting.allDay && meeting.busy && meeting.to > minutesOf(now))
    .sort((a, b) => a.from - b.from);
  const [first] = next;

  const waiting = threads.filter(needsUser);

  return {
    at: now.toISOString(),
    parts: briefParts.filter((part) => parts.includes(part)),
    decisions: waiting.map(({ id }) => id),
    inquiries: waiting.flatMap(({ inquiry }) => inquiry?.id ?? []),
    overdue: open.filter(({ due }) => due && due < today).map(({ id }) => id),
    shortage: plan.shortage,
    canWait: plan.shortage && whatCanWait(open, plan.shortage, situation),
    ended: threads.filter((chat) => stateOf(chat) === "done" && chat.request!.unread).map(({ id }) => id),
    working: threads.filter((chat) => ["working", "queued"].includes(stateOf(chat) ?? "")).map(({ id }) => id),
    tasks: last ? { count: new Set(blocks.map(({ task }) => task)).size, end: last.to } : null,
    meetings: first ? { count: next.length, first: { title: first.title, from: first.from } } : null,
    lastWeek,
  };
}

/** Finds the smallest task without a time that would help, and the day to put it off to. */
function whatCanWait(open: Task[], { due }: Shortage, situation: Situation): Brief["canWait"] {
  const today = localDay(situation.now);
  const day = nextWorkday(due < today ? today : due, situation);
  if (!day) return null;
  const helps = (task: Task) => !makePlan(open.map((one) => (one === task ? { ...one, ...putOff(one, day) } : one)), situation).shortage;
  const task = open
    // What an expert does only has to be checked, and whoever is late already doesn't wait longer.
    .filter((task) => task.due && task.due >= today && task.due <= due && !task.dueTime && !task.help)
    .sort((a, b) => a.minutes - b.minutes)
    .find(helps);
  return task ? { task: task.id, day } : null;
}
