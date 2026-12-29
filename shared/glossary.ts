/** An expert or a project whose files have a term */
export type TermSource = { kind: "expert" | "project"; id: string; name: string };

/** A term that voice input writes the way it stands here */
export type Term = {
  write: string;
  /** What speech recognition makes of it, which the app puts right */
  heard: string[];
  /** Whether the user has added it, or let the app remember a correction, or it is only in the files */
  origin: "own" | "learned" | "found";
  /** Whose files have it, too */
  sources: TermSource[];
};

/** `origin` "found" takes in a term again that the user had removed. */
export type TermDraft = Pick<Term, "write" | "heard" | "origin">;
