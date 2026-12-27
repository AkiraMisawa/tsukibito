import type { Workday } from "./plan.ts";

// What the user has to do, shared by the server and the UI. Days and times are described in days.ts.

export type TaskDraft = {
  title: string;
  /** Who asked for it. Empty if nobody did */
  asker: string;
  /** null if there is no due date */
  due: string | null;
  /** The end of the day if not given */
  dueTime: string | null;
  /** How long the user still needs for it */
  minutes: number;
  /** The first day on which it can be done */
  start: string | null;
  /** The day that the user has chosen for it. The plan finds one if not given */
  day: string | null;
  /** Id of the project it belongs to */
  project: string | null;
  /** The message that it comes from */
  source: string;
  /** Set if an expert does it */
  help?: TaskHelp;
};

/** What an expert does for a task */
export type TaskHelp = {
  /** Id of the request to the expert */
  request: string;
  /** The message to whoever asked, as the expert has written it or the user has changed it */
  reply?: string;
  /** How long the user would need without the expert. Set once there only is something to check */
  minutes?: number;
};

export type Task = TaskDraft & {
  id: string;
  /** ISO 8601 */
  createdAt: string;
  /** ISO 8601. null as long as it is open */
  doneAt: string | null;
};

export type TaskList = {
  tasks: Task[];
  /** Days without work, in addition to those that the settings leave out */
  daysOff: string[];
};

/** Whether an expert begins with a task when the user agrees, by itself, or never */
export const taskModes = ["ask", "auto", "never"] as const;
export type TaskMode = (typeof taskModes)[number];

/** An expert whose field fits a task */
export type TaskHelper = {
  /** Expert id */
  expert: string;
  /** Whether it begins without being asked */
  starts: boolean;
};

export type TaskView = TaskList & {
  workday: Workday;
  /** By expert id. "ask" for those that aren't in it */
  modes: Record<string, TaskMode>;
};
