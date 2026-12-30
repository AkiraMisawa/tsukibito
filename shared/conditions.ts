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

/** What whoever works on it has run and seen, or the user has seen themselves, and whether the condition held then */
export type Evidence = {
  /** Names the details, which are read when somebody opens them. There are none for what the user has seen */
  id: string;
  holds: boolean;
  /** Whether the user has looked themselves */
  byUser?: boolean;
  /** What they say about it, in a few words. Can be empty if it is the user */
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
  /** The name of the repository in whose copy it ran. Only set if there are several */
  in?: string;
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

/** What the app knows about whether the conditions for a change hold, at the moment when it is proposed */
export type Verification = {
  /** Not if it only changes texts for people and pictures */
  needed: boolean;
  /** Those that the user still wants, with the latest that was seen of each */
  conditions: Condition[];
  /** What the user has dropped */
  dropped: string[];
  /** How long the commands took that show it. Not set if nobody knows */
  seconds?: number;
  /** What else nobody has verified, in the words of whoever has made the change */
  left?: string;
};

/** Whether the user has to decide about it in any case */
export const isUnverified = ({ needed, conditions }: Verification): boolean =>
  needed && (conditions.length === 0 || conditions.some((condition) => standingOf(condition) !== "verified"));

/** Conditions that whoever works on them can't verify, for the user to decide how to go on */
export type Blocked = {
  conditions: Pick<Condition, "id" | "what">[];
  /** What is in the way, in the words of who asks, as what follows */
  why: string;
  /** What they have tried instead */
  tried: string[];
  /** What the user could look at, and where */
  look?: string;
  /** What would have to be open to commands */
  needs?: { kind: "folder" | "site"; target: string };
};

/** How the user has work go on: with what is missing, or without the conditions */
export type Way = "allow" | "drop";

export const isWanted = ({ dropped }: Condition): boolean => !dropped;

export type Standing = "open" | "outdated" | "failed" | "verified";

/** Only what was seen last counts, and only for the files as they are. */
export function standingOf({ evidence }: Condition): Standing {
  const last = evidence?.at(-1);
  if (!last) return "open";
  if (last.outdated) return "outdated";
  return last.holds ? "verified" : "failed";
}
