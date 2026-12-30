import type { Diagram } from "../shared/diagram.ts";
import { crosses, overlap, type Box, type Layout, type Measure, type Point } from "../web/diagramLayout.ts";

/** As wide as the letters of most fonts, so that a test needs no browser */
export const measure: Measure = (text, size) => text.length * 0.55 * size;

/** Numbers that look random, and are the same with every run */
function numbersFrom(seed: number): (below: number) => number {
  let last = seed * 7919 + 13;
  return (below) => {
    last = (last * 1_103_515_245 + 12_345) & 0x7fffffff;
    return Math.floor((last / 0x80000000) * below);
  };
}

const NOTES = ["Closing prices", "Takes the next job when it has done one", "Reads", "Adds up the results of all desks"];
const SAYS = ["", "asks", "new jobs", "the result of it", "reads at 9 pm"];

/** Makes up a diagram: 2 to 6 stages of 1 to 4 parts, with arrows to the next stage, past others, back and within one */
export function makeUp(seed: number): string {
  const pick = numbersFrom(seed);
  const parts: { id: string; stage: number }[] = [];
  const lines = ["# Made up"];
  for (let stage = 0, stages = 2 + pick(5); stage < stages; stage++) {
    lines.push(`stage Stage ${stage}`);
    for (let row = 0, rows = 1 + pick(4); row < rows; row++) {
      const id = `p${stage}${row}`;
      parts.push({ id, stage });
      lines.push(`  ${id} Part ${"abcdefghij".slice(0, 2 + pick(8))}${pick(10) === 0 ? " x4" : ""} | ${NOTES[pick(4)]} | Tool`);
    }
  }
  const joined = new Set<string>();
  for (let left = parts.length - 1 + pick(5); left > 0; left--) {
    const from = parts[pick(parts.length)]!;
    const next = parts.filter(({ stage }) => stage === from.stage + 1);
    const near = pick(4) > 0 && next.length > 0 ? next : parts.filter((part) => part !== from);
    const to = near[pick(near.length)]!;
    if (joined.has(`${from.id} ${to.id}`)) continue;
    joined.add(`${from.id} ${to.id}`);
    lines.push(`${from.id} -> ${to.id} | ${SAYS[pick(5)]}`);
  }
  return lines.join("\n");
}

const within = ({ x, y, width, height }: Box, edge: number): Box => ({
  ...{ x: x + edge, y: y + edge, width: width - 2 * edge, height: height - 2 * edge },
});
const pieces = (points: Point[]) => points.slice(1).map((end, index) => [points[index]!, end] as const);

/** How far two pieces of lines lie on each other */
function shared([a, b]: readonly [Point, Point], [c, d]: readonly [Point, Point]): number {
  const along = (["x", "y"] as const).map((axis) => {
    const other = axis === "x" ? "y" : "x";
    const isOne = [b, c, d].every((point) => Math.abs(point[axis] - a[axis]) < 3);
    const ends = [Math.max(a[other], b[other]), Math.max(c[other], d[other])];
    const starts = [Math.min(a[other], b[other]), Math.min(c[other], d[other])];
    return isOne ? Math.min(...ends) - Math.max(...starts) : 0;
  });
  return Math.max(...along);
}

/** Everything in a layout that would be hard to read */
export function faultsIn({ parts, arrows, width, height }: Layout): string[] {
  const faults: string[] = [];
  const labels = arrows.flatMap(({ label, arrow }) => (label ? [{ ...label, says: arrow.says }] : []));
  const lines = arrows.flatMap((arrow) => arrow.lines.map(({ points }) => ({ arrow, points })));
  const check = (isWrong: boolean, fault: string) => isWrong && faults.push(fault);
  parts.forEach((part, index) => {
    for (const other of parts.slice(index + 1)) check(overlap(part, other), `${part.part.id} is on ${other.part.id}`);
    for (const { says, ...label } of labels) check(overlap(within(label, 1), part), `"${says}" is on ${part.part.id}`);
    for (const { points } of lines) check(crosses(points, within(part, 2)), `a line goes through ${part.part.id}`);
    for (const text of part.lines) check(text.y > part.y + part.height, `${part.part.id} is too small`);
  });
  labels.forEach((label, index) => {
    for (const other of labels.slice(index + 1)) {
      check(overlap(within(label, 1), within(other, 1)), `"${label.says}" is on "${other.says}"`);
    }
    for (const { points } of lines) check(crosses(points, within(label, 2)), `a line goes through "${label.says}"`);
  });
  lines.forEach(({ arrow, points }, index) => {
    for (const [a, b] of pieces(points)) check(Math.abs(a.x - b.x) > 0.5 && Math.abs(a.y - b.y) > 0.5, "a line is slanted");
    for (const other of lines.slice(index + 1)) {
      if (other.arrow === arrow) continue;
      const most = Math.max(...pieces(points).flatMap((one) => pieces(other.points).map((two) => shared(one, two))));
      check(most > 3, `${arrow.arrow.from} and ${other.arrow.arrow.from} share a line`);
    }
  });
  for (const { x, y, ...box } of [...parts, ...labels]) {
    check(x < 0 || y < 0 || x + box.width > width || y + box.height > height, "something is outside");
  }
  return faults;
}

export const partsOf = ({ stages }: Diagram) => stages.flatMap(({ parts }) => parts);
