import type { LinesPart } from "./inquiries.ts";

/** What the user has said about lines of a change, for whoever works on it to answer below them */
export type LineNote = LinesPart & {
  /** Names it for the model, which copies a small number without mistakes */
  id: number;
  note: string;
  answer?: NoteAnswer;
};

export type NoteAnswer = {
  /** Whether something is different now because of the note */
  changed: boolean;
  /** What, or why nothing is */
  said: string;
};
