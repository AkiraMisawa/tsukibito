import type { Problem } from "./problems.ts";

/** How files on this computer that belong to a Git repository are getting on */
export type SyncState = {
  /** When they last had everything from the repository, or null if they never did */
  updatedAt: string | null;
  updating: boolean;
  /** Whether there is news that has to wait, because a reply is in progress */
  waiting: boolean;
  /** Why the last update failed. The files stay as they were then */
  problem: Problem | null;
};

/** `experts` is how many there are in the copy. */
export type Sharing = SyncState & { experts: number };

/** The settings and own experts of the user */
export type Personal = SyncState & {
  /** The folder with what was on this computer before the repository was used */
  replaced: string | null;
  /** The page with what was saved and isn't on the main branch yet */
  unmerged: string | null;
};
