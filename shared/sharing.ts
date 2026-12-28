import type { FileChange } from "./chat.ts";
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
  /** What was saved and isn't on the main branch yet, or null if there is nothing */
  unmerged: Unmerged | null;
};

export type Unmerged = {
  /** The pull request, or the page that shows the difference */
  url: string;
  /** Whether there is a pull request */
  opened: boolean;
  /** Why the app couldn't open one, in the words of the server */
  reason: string | null;
};

/** What an expert has on this computer and the shared repository doesn't */
export type Unshared = {
  /** Changes with the files, so that nothing is shared that the user hasn't seen */
  version: string;
  /** Whether the others have this expert, too */
  isKnown: boolean;
  files: UnsharedFile[];
  /** The last one with files of this expert, until it is merged or closed */
  proposal: Proposal | null;
};

export type UnsharedFile = FileChange & {
  /** Whether the proposal has it as it is here */
  isProposed: boolean;
  /** Whether the others can't use the expert without it */
  isNeeded: boolean;
  /** What looks personal in it */
  personal: string[];
  /** Whether there seems to be a password or key in it. Then it can't be shared. */
  hasSecret: boolean;
};

/** Files on their way to the others */
export type Proposal = {
  branch: string;
  /** The pull request, or the page to open one. null if the server doesn't say */
  url: string | null;
  /** Whether there is a pull request */
  opened: boolean;
  /** Why the app couldn't open one, in the words of the server */
  reason: string | null;
};
