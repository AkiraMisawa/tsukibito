import type { SelectedLineRange } from "@pierre/diffs";
import type { ChangedText } from "../shared/chat.ts";
import type { LinesPart } from "../shared/inquiries.ts";
import { showUnseen } from "../shared/unseen.ts";

// What the library has drawn of a difference, read from the screen. `box` is what the difference is in.

export const rootOf = (box: Element | null) => box?.querySelector("diffs-container")?.shadowRoot;

/** Side by side, a line that hasn't changed is there twice. */
function linesIn(box: Element | null) {
  return [...(rootOf(box)?.querySelectorAll<HTMLElement>("[data-line]") ?? [])].map((line) => {
    const { line: number, lineType, lineIndex } = line.dataset;
    /** Where it stands from the top, if everything is below each other, and if it is side by side */
    const [order = 0, row = 0] = lineIndex!.split(",").map(Number);
    const mark = { "change-addition": "+", "change-deletion": "-" }[lineType!] ?? " ";
    // What was there before has numbers of its own.
    const isOld = mark === "-" || line.closest("[data-deletions]") !== null;
    return { line, number: Number(number), mark, isOld, order, row };
  });
}

/** The number of a line in the file as it was, or as it is now. Side by side, what stands in a row can have both */
export type LineNumbers = { old?: number; now?: number };

/** Where the keys stop: a line, or a row if two versions stand side by side */
export type Stop = LineNumbers & { line: HTMLElement; isChanged: boolean };

/** From the top to the bottom */
export function stopsIn(box: Element | null, split: boolean): Stop[] {
  const stops = new Map<number, Stop>();
  for (const { line, number, mark, isOld, order, row } of linesIn(box)) {
    const place = split ? row : order;
    const stop = { ...(stops.get(place) ?? { line, isChanged: mark !== " " }), [isOld ? "old" : "now"]: number };
    stops.set(place, stop);
  }
  return [...stops].sort(([some], [others]) => some - others).map(([, stop]) => stop);
}

/** Lines that follow each other count as one change. The first and the last stop of each */
export function changesIn(stops: Stop[]): [first: number, last: number][] {
  const changes: [number, number][] = [];
  stops.forEach(({ isChanged }, index) => {
    if (!isChanged) return;
    const last = changes.at(-1);
    if (last?.[1] === index - 1) last[1] = index;
    else changes.push([index, index]);
  });
  return changes;
}

/** Finds a line again, or the closest one if it is no longer there. */
export function findStop(stops: Stop[], { old, now }: LineNumbers): number {
  const side = now === undefined ? "old" : "now";
  const wanted = now ?? old!;
  const distances = stops.map((stop) => Math.abs((stop[side] ?? Infinity) - wanted));
  return Math.max(distances.indexOf(Math.min(...distances)), 0);
}

/** How the library names everything from one stop to another. Two sides stand for both versions. */
export function rangeOf(from: Stop, to: Stop): SelectedLineRange {
  const pointAt = ({ old, now }: Stop, prefersOld: boolean) =>
    old !== undefined && (prefersOld || now === undefined)
      ? { number: old, side: "deletions" as const }
      : { number: now!, side: "additions" as const };
  const [start, end] = [pointAt(from, true), pointAt(to, false)];
  const [first, last] = start.side === end.side ? [pointAt(from, false), pointAt(to, true)] : [start, end];
  return { start: first.number, side: first.side, end: last.number, endSide: last.side };
}

type Marked = Pick<LinesPart, "lines" | "gone" | "text">;

/** What the user has marked. A line that hasn't changed gets the number that it has now. */
export function readLines(box: Element | null, split: boolean, range: SelectedLineRange): Marked {
  const { start, end, side, endSide = side } = range;
  const all = linesIn(box);
  const place = split ? "row" : "order";
  const find = (number: number, side?: string) =>
    all.find((line) => line.number === number && line.isOld === (side === "deletions"))![place];
  const [first, last] = [find(start, side), find(end, endSide)].sort((a, b) => a - b) as [number, number];
  const isMarked = ({ isOld, [place]: at }: (typeof all)[number]) =>
    at >= first && at <= last && (!split || side !== endSide || isOld === (side === "deletions"));
  const orders = new Set(all.filter(isMarked).map(({ order }) => order));
  const marked = all
    .filter(({ order, mark, isOld }) => orders.has(order) && (mark === "-" || !isOld))
    .sort((a, b) => a.order - b.order);
  const now = marked.filter(({ isOld }) => !isOld);
  const numbers = (now.length > 0 ? now : marked).map(({ number }) => number);
  return {
    lines: [...new Set([numbers[0], numbers.at(-1)])].join("-"),
    ...(now.length === 0 && { gone: true }),
    text: marked.map(({ line, mark }) => `${mark}${line.textContent.replace(/\n$/, "")}`).join("\n"),
  };
}

export type Place = {
  side: "additions" | "deletions";
  start: number;
  end: number;
  /** Whether the lines are gone, and this is one that is like them */
  isOther?: true;
};

/** How far from its lines a note can be when they are gone. Beyond it, others are likely to be about something else. */
const NEAR = 20;
const LIKE = 0.6;

const wordsOf = (line: string): string[] => line.match(/[\p{L}\p{N}_]+/gu) ?? [];

/** How much of two lines is the same, from 0 to 1 */
function compareWords(some: string[], others: string[]): number {
  const rest = [...others];
  const same = some.filter((word) => rest.includes(word) && rest.splice(rest.indexOf(word), 1));
  return (2 * same.length) / (some.length + others.length || 1);
}

/**
 * Where lines that the user has marked are now: those with the same text that are closest to where they were.
 * If somebody has changed them since, it is the line close to them that is most like one of them, or null.
 */
export function findLines({ lines, gone, text }: Marked, { before, after }: ChangedText): Place | null {
  const [first, last = first] = lines.split("-").map(Number) as [number, number?];
  const own = text.split("\n").filter((line) => gone || !line.startsWith("-")).map((line) => line.slice(1));
  // The end can be missing, and what stood between them where the pane doesn't show it.
  const known = own.length === last - first + 1 ? own : own.slice(0, 1);
  const isSame = (line: string | undefined, known: string) =>
    known.endsWith("…") ? line?.startsWith(known.slice(0, -1)) : line === known;
  const now = showUnseen((gone ? before : after) ?? "").split(/\r?\n/);
  const starts = now.flatMap((_, at) => (known.every((line, index) => isSame(now[at + index], line)) ? [at + 1] : []));
  const [start] = starts.sort((a, b) => Math.abs(a - first) - Math.abs(b - first));
  const side = gone ? "deletions" : "additions";
  if (start !== undefined) return { side, start, end: start + last - first };
  const near = now.flatMap((line, at) => {
    const number = at + 1;
    const like = Math.max(...known.map((each) => compareWords(wordsOf(each), wordsOf(line))));
    const distance = Math.max(first - number, number - last, 0);
    return like >= LIKE && distance <= NEAR ? [{ number, like, distance }] : [];
  });
  const [best] = near.sort((a, b) => b.like - a.like || a.distance - b.distance);
  return best ? { side, start: best.number, end: best.number, isOther: true } : null;
}

/** Whether the pane shows a line. The library hides those far from every change until the user opens them. */
export const isShown = (box: Element | null, { side, end }: Place): boolean =>
  !!rootOf(box)?.querySelector(`slot[name="annotation-${side}-${end}"]`);

/** The number of the first line that differs between two versions of a file */
export function firstDifference(before: string, after: string): number {
  const known = before.split("\n");
  const lines = after.split("\n");
  const first = lines.findIndex((line, index) => line !== known[index]);
  // What was at the end is gone.
  return first === -1 ? lines.length : first + 1;
}

/** The number that a line has after something was written above or below it */
export function numberAfter(number: number, before: string, after: string): number {
  const [old, now] = [before.split("\n"), after.split("\n")];
  const first = old.findIndex((line, index) => line !== now[index]);
  if (first === -1 || number <= first) return number;
  const most = Math.min(old.length, now.length) - first;
  let same = 0;
  while (same < most && old.at(-1 - same) === now.at(-1 - same)) same += 1;
  return number > old.length - same ? number + now.length - old.length : number;
}
