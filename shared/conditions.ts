/** So long one may be that the user writes. It is a line, not a description. */
export const MAX_CONDITION = 300;

/** Something that has to hold before work counts as done */
export type Condition = {
  id: string;
  /** In one line, so that it is either true or not */
  what: string;
  /** How it will be verified. Not set until whoever works on it has said so about one of the user */
  how?: string;
  /** The user if they want it, or else the id of the expert whose idea it is, null for tsukibito */
  from: { user: true } | { expert: string | null };
  /** Whether the user doesn't want it any more */
  dropped?: boolean;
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
