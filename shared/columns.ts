// How wide the columns of a table get where nothing can be measured, such as on paper.

/** Characters as wide as they are high */
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF01-\uFF60]/u;
/** Of the height, for all others. A little more than in most fonts */
const NARROW = 0.56;

/** About how wide a text gets, in the unit of its size */
export const widthOf = (text: string, size: number) =>
  [...text].reduce((sum, character) => sum + (WIDE.test(character) ? 1 : NARROW), 0) * size;

type Room = {
  /** Of the text */
  size: number;
  /** Of the whole table */
  width: number;
  /** Beside the text of a cell, on both sides together */
  edges: number;
};

/** A small table is no wider than this many times what it needs */
const MOST_STRETCHED = 1.5;

/** As wide as what stands in them needs. Together, they never take more than there is */
export function columnWidths(rows: string[][], { size, width, edges }: Room): number[] {
  const needed = rows[0]!.map((_, column) => Math.max(...rows.map((row) => widthOf(row[column] ?? "", size))) + edges);
  const add = (widths: number[]) => widths.reduce((sum, each) => sum + each, 0);
  const all = add(needed);
  if (all <= width) return needed.map((each) => each * Math.min(width / all, MOST_STRETCHED));
  // Long texts break, so that numbers don't have to.
  const fair = width / needed.length;
  const short = add(needed.filter((each) => each <= fair));
  const long = all - short;
  return needed.map((each) => (each <= fair ? each : (each / long) * (width - short)));
}
