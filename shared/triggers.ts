// Work that experts start by themselves, shared by the server and the UI.
import type { Effort } from "./effort.ts";
import type { Problem } from "./problems.ts";

export type TriggerDraft = {
  /** Expert id */
  expert: string;
  /** Id of the project that the requests belong to, if any */
  project?: string;
  /** Title of the requests */
  title: string;
  /** What to ask the expert */
  message: string;
  when: Schedule | FileWatch;
  /** The usual one of the expert if not given */
  effort?: Effort;
  /** A run stops once it has sent and received more tokens than this */
  maxTokens: number;
  maxRunsPerDay: number;
};

export type Schedule = {
  kind: "schedule";
  /** Local time as HH:mm */
  time: string;
  /** Days of the week from 0 (Sunday) to 6. Every day if empty */
  days: number[];
};

export type FileWatch = {
  kind: "files";
  /** An absolute path. * stands for any part of a name and ** for any folders */
  path: string;
};

export type Trigger = TriggerDraft & {
  id: string;
  enabled: boolean;
  /** Whether a run is in progress */
  running: boolean;
  /** ISO 8601. Only for schedules that are switched on */
  nextRun: string | null;
  lastRun: TriggerRun | null;
  /** Why it can't be checked, for example because the folder is missing */
  problem: Problem | null;
};

export type TriggerRun = {
  /** ISO 8601 */
  at: string;
  /** The conversation. Not set if none could be started */
  chatId?: string;
  problem?: Problem;
};

export type Triggers = {
  /** Whether all of them are stopped for now */
  paused: boolean;
  triggers: Trigger[];
};
