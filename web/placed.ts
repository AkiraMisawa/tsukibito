import type { Spoken } from "../shared/speech.ts";

/** A piece of what was said, where the text has it */
export type Placed = Spoken & {
  at: number;
  /** What was selected there before */
  replaced: string;
};

/** Japanese has no spaces between sentences. */
const ENDS_WITH_WORD = /[\p{Script=Latin}!-~]$/u;
const BEGINS_WITH_WORD = /^[\p{Script=Latin}!-~]/u;

/** Puts a piece where the cursor is, with a space between two words. */
export function place(text: string, spoken: Spoken, from: number, to: number): { text: string; piece: Placed } {
  const [before, after] = [text.slice(0, from), text.slice(to)];
  const gap = ENDS_WITH_WORD.test(before) && BEGINS_WITH_WORD.test(spoken.text) ? " " : "";
  return {
    text: before + gap + spoken.text + after,
    piece: { ...spoken, text: gap + spoken.text, heard: gap + spoken.heard, at: from, replaced: text.slice(from, to) },
  };
}

/** Where the piece is by now, or -1 if the user has changed it. The same words may stand elsewhere, too. */
export function find(text: string, { text: said, at }: Pick<Placed, "text" | "at">): number {
  const [before, after] = [text.lastIndexOf(said, at), text.indexOf(said, at)];
  if (before === -1 || after === -1) return Math.max(before, after);
  return at - before < after - at ? before : after;
}

/** Puts something else in the place of the pieces that the user hasn't changed. */
export function exchange(text: string, pieces: Placed[], by: (piece: Placed) => string): string {
  // The places are right as long as nothing before them has changed.
  return pieces.reduceRight((text, piece) => {
    const at = find(text, piece);
    return at === -1 ? text : text.slice(0, at) + by(piece) + text.slice(at + piece.text.length);
  }, text);
}
