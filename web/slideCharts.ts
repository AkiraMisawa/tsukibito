// How a chart stands on a slide, where nobody can point at it to read more.
import { buildScene, ChartDefinition } from "@ex-grid/chart";
import { widthOf } from "../shared/columns.ts";
import { blocksOf, type Slide } from "../shared/slides.ts";
import type { SlideFigures } from "./slideFigures.ts";

export type Range = { from: number; to: number };

/** Charts with the same axis still show their lines well if each takes this much of the height */
const LEAST_SHARE = 1 / 3;
/** Of the texts in a chart, in points */
export const CHART_TEXT = 12;
/** How high the place of a bar is at least that lies beside its name */
const LEAST_BAR = 20;

/** What the axes of charts from the same file reach together, because they stand on one slide to be compared */
export function commonRange(slide: Slide, figures: SlideFigures, file: string): Range | undefined {
  const ranges = blocksOf(slide).flatMap((block): Range[] => {
    const figure = block.kind === "figure" ? figures.get(block.node.url) : undefined;
    if (figure?.kind !== "chart" || figure.file !== file) return [];
    const { series } = figure.definition;
    const values = series.flatMap(({ points }) => points.flatMap(({ y }) => (y === null ? [] : [Number(y)])));
    return values.length > 0 ? [{ from: Math.min(...values), to: Math.max(...values) }] : [];
  });
  if (ranges.length < 2) return undefined;
  const all = { from: Math.min(...ranges.map(({ from }) => from)), to: Math.max(...ranges.map(({ to }) => to)) };
  // Prices beside rates would make a flat line of one of them.
  return ranges.every(({ from, to }) => to - from >= LEAST_SHARE * (all.to - all.from)) ? all : undefined;
}

type Room = { width: number; height: number };

/** Whether the bars lie, each beside its name, because the names are too long to stand side by side */
function hasLongNames(definition: ChartDefinition, { width, height }: Room): boolean {
  const { axis, series } = definition;
  if (axis.values !== "labels" || series.some(({ kind }) => kind !== "amount")) return false;
  if (axis.labels.length * LEAST_BAR > height) return false;
  return buildScene(definition, { width, height, textWidth: (text) => widthOf(text, CHART_TEXT) }).xAngle !== 0;
}

/** The chart as it stands in a place of this size. With `range`, its axis reaches at least these values. */
export function toSlideChart(definition: ChartDefinition, room: Room, range?: Range): ChartDefinition {
  const { axis, series } = definition;
  const down = hasLongNames(definition, room);
  if (!down && !range) return definition;
  return new ChartDefinition({
    axis: { ...axis, down },
    series,
    // ExChart can't be given the ends of an axis, but it makes room for a band. The style sheet hides that.
    referenceLines: range && [{ name: "Range", ...range }],
  });
}
