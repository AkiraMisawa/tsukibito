import type { Trigger, TriggerRun } from "./triggers.ts";

// What has come of the work in one week, from Monday to Sunday, shared by the server and the UI. The
// app puts it together from what it knows, so no model is asked.

/** A time at which a request was over. It holds until something goes on there */
export type Ending = {
  /** ISO 8601 */
  at: string;
  /** The conclusion of that time */
  conclusion?: string;
  /** When it went on (ISO 8601). Not set if it is still over */
  until?: string;
};

/**
 * Why something is left, in the order of what matters most to the user: it waits for them, it should
 * have been done by now, they have to look at the result, a pull request is open, or it is in progress
 */
export const reasonsLeft = ["waiting", "late", "look", "pull", "working"] as const;
export type ReasonLeft = (typeof reasonsLeft)[number];

/** A request or a task. If an expert does a task, the two are one */
export type WeekItem = {
  title: string;
  /** The id of the request */
  request?: string;
  /** The id of the task */
  task?: string;
  /** Expert id. null if tsukibito does it itself, and not set if the user does */
  expert?: string | null;
  /** Who has asked the user for it */
  asker?: string;
  project?: string;
  due?: string;
  /** What has come of it */
  conclusion?: string;
  /** When it ended (ISO 8601). For what was left in an earlier week, that is later. null if it is open now */
  endedAt: string | null;
  /** Why it is left now. Not set if it has ended */
  left?: ReasonLeft;
  /** Since when nothing has moved, or since when somebody is at work (ISO 8601) */
  since?: string;
  /** What the user has to decide */
  question?: string;
};

/** "stopped" means that it didn't get to its end, or couldn't begin */
export type WeekRun = TriggerRun & { state: "done" | "working" | "waiting" | "stopped" };

/** What a piece of automatic work has done in a week, the first run first */
export type WeekRuns = Pick<Trigger, "id" | "title" | "expert" | "project"> & {
  /** Not set if it was deleted since */
  when?: Trigger["when"];
  runs: WeekRun[];
};

export type Week = {
  /** The day on which it begins */
  monday: string;
  /** Whether it isn't over yet */
  isCurrent: boolean;
  /** The latest first */
  ended: WeekItem[];
  /** What is open now, or for an earlier week what was open at its end. What matters most comes first */
  left: WeekItem[];
  automatic: WeekRuns[];
};

/** A week in numbers */
export type WeekCount = {
  ended: number;
  left: number;
  /** How often automatic work has run, and how often it didn't get to its end */
  runs: number;
  stopped: number;
};

/** What the first brief of a week says about the one before. `monday` is the day on which that began */
export type LastWeek = WeekCount & { monday: string };

/** null if there is nothing to tell */
export function sumUp(week: Week): LastWeek | null {
  const count = countWeek(week);
  return count.ended + count.left + count.runs > 0 ? { monday: week.monday, ...count } : null;
}

export function countWeek({ ended, left, automatic }: Pick<Week, "ended" | "left" | "automatic">): WeekCount {
  const runs = automatic.flatMap(({ runs }) => runs);
  const stopped = runs.filter(({ state }) => state === "stopped");
  return { ended: ended.length, left: left.length, runs: runs.length, stopped: stopped.length };
}
