import type { Meeting } from "./calendar.ts";
import type { Config } from "./config.ts";
import { addDays, localDay, minutesOf, toMinutes, weekdayOf } from "./days.ts";
import type { PlannedAt, Task } from "./tasks.ts";

const END_OF_DAY = 24 * 60;
/** How many days the plan looks ahead, so that it ends even if no day has time for work */
export const DAYS_AHEAD = 120;
/** Shorter pieces of a longer task are left out if the deadlines allow it */
const LEAST_PIECE = 30;
/** The plan for today begins at such a step, so that it doesn't change every minute */
const STEP = 5;

export type Workday = Config["workday"];

/** What the plan is made for */
export type Situation = {
  workday: Workday;
  meetings: Meeting[];
  daysOff: string[];
  now: Date;
};

/** A time to work on a task, in minutes since midnight */
export type Block = { task: Task; from: number; to: number };

export type DayPlan = {
  day: string;
  /** Minutes between the meetings, less what stays free for sudden requests */
  room: number;
  blocks: Block[];
};

/** A deadline that can't be met */
export type Shortage = {
  due: string;
  dueTime: string | null;
  /** How much time is missing until then */
  minutes: number;
  /** Whether it could be met without the days that the user has chosen */
  byChoice: boolean;
};

export type Plan = { days: DayPlan[]; shortage: Shortage | null };

type Gap = { from: number; to: number };
type Filling = { days: DayPlan[]; left: Map<Task, number> };

/**
 * Puts the open tasks into the time between the meetings, those that are due first at first. If that
 * misses a deadline, every other order misses one too, so the app can say so for certain. Only the
 * days that the user has chosen come before that.
 */
export function makePlan(tasks: Task[], situation: Situation): Plan {
  const open = tasks.filter(({ doneAt }) => !doneAt);
  const today = localDay(situation.now);
  const fill = (chosenDays: boolean, piece: number) => fillDays(open, situation, chosenDays, piece);

  // Longer pieces are nicer to work with, but a deadline counts more.
  const nice = fill(true, LEAST_PIECE);
  if (!findShortage(open, nice, today)) return { days: nice.days, shortage: null };
  const full = fill(true, 0);
  const shortage = findShortage(open, full, today);
  if (!shortage) return { days: full.days, shortage };
  const byChoice = open.some(({ day }) => day) && !findShortage(open, fill(false, 0), today);
  return { days: full.days, shortage: { ...shortage, byChoice } };
}

/** The tasks that the plan ends after they are due, if at all */
export function lateTasks({ days }: Plan, tasks: Task[], now: Date): Set<Task> {
  const today = localDay(now);
  const planned = new Map(tasks.map((task) => [task, 0]));
  const late = new Set<Task>();
  for (const { day, blocks } of days) {
    for (const { task, from, to } of blocks) {
      planned.set(task, (planned.get(task) ?? 0) + to - from);
      if (isAfter(day, to, deadlineOf(task, today))) late.add(task);
    }
  }
  for (const [task, minutes] of planned) {
    if (!task.doneAt && task.due && minutes < task.minutes) late.add(task);
  }
  return late;
}

/** When a plan begins with a task. null if it has no time for it */
export function plannedAt(task: Task | null, { days }: Plan): PlannedAt | null {
  for (const { day, blocks } of days) {
    const block = blocks.find((block) => block.task.id === task?.id);
    if (block) return { day, at: block.from };
  }
  return null;
}

/** The next working day after a day. null if there is none for long */
export function nextWorkday(day: string, situation: Omit<Situation, "now">): string | null {
  for (let count = 1; count <= DAYS_AHEAD; count++) {
    const next = addDays(day, count);
    if (isWorkday(next, situation)) return next;
  }
  return null;
}

/** What puts a task off to a day. Whoever asked has to agree if it was due before. */
export function putOff({ start, due }: Task, day: string): Partial<Task> {
  return {
    day,
    ...(start && start > day && { start: null }),
    ...(due && due < day && { due: day, dueTime: null }),
  };
}

/** Whether the user works on this day at all */
export function isWorkday(
  day: string,
  { workday, meetings, daysOff }: Omit<Situation, "now">,
): boolean {
  return (
    workday.days.includes(weekdayOf(day)) &&
    !daysOff.includes(day) &&
    !meetings.some((meeting) => meeting.day === day && meeting.allDay && meeting.busy)
  );
}

function fillDays(open: Task[], situation: Situation, chosenDays: boolean, piece: number): Filling {
  const today = localDay(situation.now);
  const left = new Map(open.map((task) => [task, task.minutes]));
  const days: DayPlan[] = [];
  // A day that has passed without the task being done means today.
  const chosen = ({ day }: Task) => (chosenDays && day ? (day < today ? today : day) : null);
  const byUrgency = open.toSorted((a, b) => compareDeadlines(a, b, today));

  for (let ahead = 0; ahead < DAYS_AHEAD; ahead++) {
    if (![...left.values()].some((minutes) => minutes > 0)) break;
    const day = addDays(today, ahead);
    const gaps = gapsOf(day, situation);
    const room = roomOf(gaps, day, situation);
    const queue = [
      ...byUrgency.filter((task) => chosen(task) === day),
      ...byUrgency.filter((task) => (chosen(task) ?? "") < day),
    ].filter(({ start }) => !start || start <= day);

    const blocks: Block[] = [];
    let rest = room;
    for (let { from, to } of gaps) {
      while (from < to && rest > 0) {
        const time = Math.min(rest, to - from);
        const task = queue.find((task) => {
          const needed = left.get(task)!;
          return needed > 0 && time >= Math.min(needed, piece);
        });
        if (!task) break;
        const minutes = Math.min(time, left.get(task)!);
        blocks.push({ task, from, to: from + minutes });
        left.set(task, left.get(task)! - minutes);
        from += minutes;
        rest -= minutes;
      }
    }
    if (room > 0) days.push({ day, room, blocks });
  }
  return { days, left };
}

/** The time between the meetings of a day, from now on */
function gapsOf(day: string, situation: Situation, fromNow = true): Gap[] {
  if (!isWorkday(day, situation)) return [];
  const { workday, meetings, now } = situation;
  const taken = meetings
    .filter((meeting) => meeting.day === day && meeting.busy)
    .map(({ from, to }) => ({ from, to }));
  taken.push({ from: toMinutes(workday.breakStart), to: toMinutes(workday.breakEnd) });
  const end = toMinutes(workday.end);
  const gaps: Gap[] = [];
  let at = toMinutes(workday.start);
  if (fromNow && day === localDay(now)) at = Math.max(at, Math.ceil(minutesOf(now) / STEP) * STEP);
  for (const { from, to } of taken.sort((a, b) => a.from - b.from)) {
    if (Math.min(from, end) > at) gaps.push({ from: at, to: Math.min(from, end) });
    at = Math.max(at, to);
  }
  if (at < end) gaps.push({ from: at, to: end });
  return gaps;
}

/** What stays free for sudden requests gets less as the day goes on. */
function roomOf(gaps: Gap[], day: string, situation: Situation): number {
  const free = sumOf(gaps);
  const whole = sumOf(gapsOf(day, situation, false));
  if (whole === 0) return 0;
  const buffer = Math.min(situation.workday.buffer, whole) * (free / whole);
  return free - Math.round(buffer / STEP) * STEP;
}

function sumOf(gaps: Gap[]): number {
  return gaps.reduce((sum, { from, to }) => sum + to - from, 0);
}

type Deadline = { day: string; minutes: number };

/** What is late already is due today. */
function deadlineOf({ due, dueTime }: Task, today: string): Deadline | null {
  if (!due) return null;
  if (due < today) return { day: today, minutes: END_OF_DAY };
  return { day: due, minutes: dueTime ? toMinutes(dueTime) : END_OF_DAY };
}

function compareDeadlines(a: Task, b: Task, today: string): number {
  const [first, second] = [deadlineOf(a, today), deadlineOf(b, today)];
  if (!first || !second) return Number(!first) - Number(!second);
  return first.day.localeCompare(second.day) || first.minutes - second.minutes;
}

function isAfter(day: string, minutes: number, deadline: Deadline | null): boolean {
  if (!deadline) return false;
  return day > deadline.day || (day === deadline.day && minutes > deadline.minutes);
}

/** Finds the deadline until which most time is missing. */
function findShortage(open: Task[], { days, left }: Filling, today: string): Shortage | null {
  let shortage: Shortage | null = null;
  for (const task of open) {
    const end = deadlineOf(task, today);
    if (!end) continue;
    const first = open.filter((other) => other.due && compareDeadlines(other, task, today) <= 0);
    let minutes = first.reduce((sum, task) => sum + left.get(task)!, 0);
    for (const { day, blocks } of days) {
      for (const { task, from, to } of blocks) {
        if (day < end.day || !first.includes(task)) continue;
        minutes += day > end.day ? to - from : Math.max(0, to - Math.max(from, end.minutes));
      }
    }
    if (minutes <= (shortage?.minutes ?? 0)) continue;
    const dueTime = end.minutes === END_OF_DAY ? null : task.dueTime;
    shortage = { due: end.day, dueTime, minutes, byChoice: false };
  }
  return shortage;
}
