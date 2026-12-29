/** Why it is worth looking at how the changes to a repository are verified */
export type Reason =
  /** Checks on GitHub failed although the tests had passed on this computer. */
  | { kind: "missed"; requests: number }
  /** They ended in two ways with the same files. */
  | { kind: "unsteady"; commands: string[] }
  | { kind: "untested"; requests: number }
  /** Such as a backend beside a frontend. The files that show it */
  | { kind: "grown"; files: string[] }
  /** What it takes for a change. `before` is set if it took much less then. */
  | { kind: "slow"; seconds: number; before?: number };

/** A proposal to look at the verification of a repository again */
export type Checkup = {
  /** Names the repository on every computer. */
  place: string;
  /** The name of the repository */
  name: string;
  reasons: Reason[];
  /** Who gets it: whoever has changed the repository last */
  expert: string;
  project: string | null;
};
