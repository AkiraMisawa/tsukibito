import type { Problem } from "./problems.ts";

/** How the copy of the shared experts on this computer is getting on */
export type Sharing = {
  /** When it was last the same as the repository, or null if it never was */
  updatedAt: string | null;
  updating: boolean;
  /** Whether there is news that has to wait, because a reply is in progress */
  waiting: boolean;
  /** How many there are in the copy */
  experts: number;
  /** Why the last update failed. The copy stays as it was then */
  problem: Problem | null;
};
