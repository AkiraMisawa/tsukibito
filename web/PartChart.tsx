import type { ChartDefinition } from "@ex-grid/chart";
import type { Box, Measure } from "./diagramLayout.ts";
import { useLanguage } from "./language.ts";

type Props = { definition: ChartDefinition; box: Box; measure: Measure };

type Place = { x: number; y: number | null };

const DAY_MS = 86_400_000;
/** The day 0 of an axis with dates is the first one of the year 1 */
const FIRST_DAY = Date.UTC(2000, 0, 1) / DAY_MS - 730_119;
/** Of the height, for the text below and above the lines */
const TEXT = 0.2;

/** A chart small enough for a part of a diagram. It says how high its values go and where it begins and ends */
export function PartChart({ definition: { axis, series }, box, measure }: Props) {
  const language = useLanguage();
  const places = series.flatMap(({ points }) => points as readonly Place[]).filter(({ y }) => y !== null);
  if (places.length === 0) return null;
  const across = rangeOf(places.map(({ x }) => x));
  const values = rangeOf(places.map(({ y }) => y!));
  // From zero, so that a small change doesn't look like a large one
  const [low, high] = [Math.min(0, values[0]), Math.max(0, values[1])];

  const size = box.height * TEXT * 0.9;
  const [top, bottom] = [box.y + box.height * TEXT, box.y + box.height * (1 - TEXT)];
  const isBars = series[0]!.kind === "amount";
  const slot = isBars ? box.width / (across[1] - across[0] + 1) : 0;
  const toX = (x: number) => box.x + slot / 2 + ((x - across[0]) / (across[1] - across[0] || 1)) * (box.width - slot);
  const toY = (y: number) => bottom - ((y - low) / (high - low || 1)) * (bottom - top);

  const { formatCode } = series[0]!;
  const numbers = new Intl.NumberFormat(language, {
    ...(formatCode?.endsWith("%") ? { style: "percent" } : { notation: "compact" }),
    maximumSignificantDigits: 3,
  });
  const days = new Intl.DateTimeFormat(language, { month: "numeric", day: "numeric", timeZone: "UTC" });
  const nameOf = (x: number) => {
    if (axis.values === "labels") return axis.labels![x]!;
    return axis.values === "dates" ? days.format((x + FIRST_DAY) * DAY_MS) : numbers.format(x);
  };
  const ends = [...new Set(across)].map(nameOf);
  const widths = ends.map((name) => measure(name, size, "note"));
  const fits = widths.reduce((sum, width) => sum + width + size, 0) < box.width + size;

  return (
    <g data-kind="chart">
      {series.map(({ id, points }, index) =>
        isBars ? (
          <path
            key={id}
            data-kind={index === 0 ? "bars" : "other-bars"}
            strokeWidth={Math.max(1, (slot * 0.7) / series.length)}
            d={(points as readonly Place[])
              .flatMap(({ x, y }) => {
                const at = toX(x) + ((index - (series.length - 1) / 2) * slot * 0.7) / series.length;
                return y === null ? [] : `M${at.toFixed(1)} ${toY(0).toFixed(1)}V${toY(y).toFixed(1)}`;
              })
              .join("")}
          />
        ) : (
          <path
            key={id}
            data-kind={index === 0 ? "curve" : "other-curve"}
            d={toCurve((points as readonly Place[]).map(({ x, y }) => ({ x: toX(x), y: y === null ? null : toY(y) })))}
          />
        ),
      )}
      <path data-kind="base" d={`M${box.x} ${toY(0)}h${box.width}`} />
      <text x={box.x} y={box.y + size * 0.9} fontSize={size}>
        {numbers.format(values[1])}
      </text>
      {fits &&
        ends.map((name, index) => (
          <text
            key={index}
            x={index === 0 ? box.x : box.x + box.width}
            y={box.y + box.height}
            fontSize={size}
            textAnchor={index === 0 ? "start" : "end"}
          >
            {name}
          </text>
        ))}
    </g>
  );
}

function rangeOf(values: number[]): [number, number] {
  let [least, most] = [Infinity, -Infinity];
  for (const value of values) [least, most] = [Math.min(least, value), Math.max(most, value)];
  return [least, most];
}

/** Joins the points. Of those that share a pixel across, only the first, the last and the outermost can be seen. */
function toCurve(places: Place[]): string {
  let path = "";
  let isJoined = false;
  const seen = Map.groupBy(places, ({ x }) => Math.round(x));
  for (const group of seen.values()) {
    const heights = rangeOf(group.flatMap(({ y }) => y ?? []));
    const kept = group.filter(({ y }, index) => index === 0 || index === group.length - 1 || y === null || heights.includes(y));
    for (const { x, y } of kept) {
      if (y !== null) path += `${isJoined ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
      isJoined = y !== null;
    }
  }
  return path;
}
