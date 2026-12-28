import type { Problem } from "./problems.ts";

/** A pull request that an expert has opened in a request, as the app saw it last */
export type PullRequest = {
  url: string;
  /** The name of the repository */
  repository: string;
  number: number;
  /** Not set if it was opened before the app kept it */
  title?: string;
  state: "open" | "merged" | "closed";
  /** null if there are none, or if the sign-in may not see them */
  checks: "running" | "passed" | "failed" | null;
  /** The names of the checks that have failed */
  failed: string[];
  /** How many comments have come since the user last had a say in the request */
  comments: number;
  /** Whether a reviewer agrees, and nobody asks for changes */
  approved: boolean;
  /** Whether it conflicts with what others have merged */
  conflicts: boolean;
  /** Whether the user should decide what happens next */
  needsWork: boolean;
  /** Why the app could not look at it */
  problem: Problem | null;
};

/**
 * Whether the expert begins right away with what is new, or what holds it back: a stop of the user,
 * the tokens of today, or checks that it can't get to pass
 */
export type OnComments = "begins" | "paused" | "used-up" | "stuck";
