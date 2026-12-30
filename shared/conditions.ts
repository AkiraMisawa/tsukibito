/** So long one may be that the user writes. It is a line, not a description. */
export const MAX_CONDITION = 300;

/** Something that has to hold before work counts as done */
export type Condition = {
  id: string;
  /** In one line, so that it is either true or not */
  what: string;
  /** How it will be verified. Not set until whoever works on it has said so about one of the user */
  how?: string;
  /** Whether that is how the user wants it */
  isUsersWay?: boolean;
  /** The user if they want it, or else the id of the expert whose idea it is, null for tsukibito */
  from: { user: true } | { expert: string | null };
  /** Whether the user doesn't want it any more */
  dropped?: boolean;
  /** What was seen of it, the latest last */
  evidence?: Evidence[];
};

/** What whoever works on it has run and seen, and whether the condition held then */
export type Evidence = {
  /** Names the details, which are read when somebody opens them */
  id: string;
  holds: boolean;
  /** What they say about it, in a few words */
  said: string;
  /** When the last of it was seen */
  at: string;
  /** The files at that moment: the id that Git has for all of them together, by the name of the repository */
  files: Record<string, string>;
  /** Whether they are different now */
  outdated?: boolean;
};

export type EvidenceDetails = {
  ran: Ran[];
  /** See `Trial` */
  pictures: string[];
};

/** A command that has ended, as the app has seen it */
export type Ran = {
  command: string;
  exitCode: number;
  endedAt: number;
  /** Not set if nobody knows */
  seconds?: number;
  output: string;
  /** Whether the beginning of the output is left out */
  cut?: boolean;
};

/** All of them for the same work. The conversation shows them where the first ones were named */
export type ConditionList = {
  id: string;
  conditions: Condition[];
  /** Whether the user has changed something, and whoever works on it hasn't heard of that yet */
  changed?: boolean;
  /** Whether that work is over. The next ones that are named are for other work */
  over?: boolean;
};

export const isWanted = ({ dropped }: Condition): boolean => !dropped;

export type Standing = "open" | "outdated" | "failed" | "verified";

/** Only what was seen last counts, and only for the files as they are. */
export function standingOf({ evidence }: Condition): Standing {
  const last = evidence?.at(-1);
  if (!last) return "open";
  if (last.outdated) return "outdated";
  return last.holds ? "verified" : "failed";
}
