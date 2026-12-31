import type { ChartDefinition, ChartSeries } from "@ex-grid/chart";
import { escape, type OfficeFile } from "./file.ts";
import { cellsOf, headOf, toWorkbook, type Cell } from "./workbook.ts";

const CHART = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006/main";
const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NAMES = `xmlns:c="${CHART}" xmlns:a="${DRAWING}" xmlns:r="${RELATIONS}"`;
const CHART_TYPE = "application/vnd.openxmlformats-officedocument.drawingml.chart+xml";
const WORKBOOK_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
/** ExChart counts days from the first one of the year 1, and Excel from the end of 1899 */
const EXCEL_DAYS = 693_593;
/** Up to so many bars have their values, which need no axis then */
const MOST_LABELLED = 12;
/** How many accents a theme has */
const COLOURS = 6;
/** About how many days have their names below a chart */
const NAMED_DAYS = 8;

const fill = (colour: string) => `<a:solidFill><a:schemeClr val="${colour}"/></a:solidFill>`;
/** The colour of the text, of which so many percent are left */
const faint = (percent: number) =>
  `<a:solidFill><a:schemeClr val="tx1"><a:lumMod val="${percent * 1000}"/><a:lumOff val="${(100 - percent) * 1000}"/></a:schemeClr></a:solidFill>`;
const NO_LINE = "<a:ln><a:noFill/></a:ln>";
const dot = (colour: string) => `<c:symbol val="circle"/><c:size val="6"/><c:spPr>${colour}${NO_LINE}</c:spPr>`;

/** Adds a chart with its data, so that others can change it. Returns the path of its part. `size` is that of its text */
export function addChart(file: OfficeFile, folder: string, number: number, definition: ChartDefinition, size: number): string {
  const path = `${folder}/charts/chart${number}.xml`;
  const workbook = `${folder}/embeddings/chart${number}.xlsx`;
  const { series, axis } = definition;
  const hasBars = series[0]!.kind === "amount";
  const hasDays = axis.values === "dates";
  const kind = hasBars ? "bar" : axis.values === "numbers" ? "scatter" : "line";

  const { places, values } = tabulate(series);
  const across = places.map((x) => (hasDays ? x - EXCEL_DAYS : axis.values === "labels" ? axis.labels[x]! : x));
  const head = [axis.title || null, ...series.map(({ name }) => name)];
  const rows = across.map((cell, row) => [cell, ...values.map((column) => column[row]!)]);
  file.addMedia(workbook, WORKBOOK_TYPE, toWorkbook([head, ...rows], hasDays));

  const text = `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size * 100}">${fill("tx1")}</a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
  const isLabelled = hasBars && places.length * series.length <= MOST_LABELLED;
  const names = axis.values === "labels" ? stringsAt(0, across.map(String)) : numbersAt(0, across as number[], hasDays ? "yyyy/m/d" : "General");
  /** A line goes on over a place that only others have, and ends where its own value is missing. */
  const isSpanned = !series.some(({ points }) => points.some(({ y }) => y === null));
  const written = series.map((one, index) => {
    const column = values[index]!;
    const colour = fill(`accent${(index % COLOURS) + 1}`);
    const about = `<c:idx val="${index}"/><c:order val="${index}"/><c:tx>${reference("str", headOf(index + 1), [one.name])}</c:tx>`;
    const numbers = numbersAt(index + 1, column, formatOf(one));
    if (hasBars) {
      const labels = isLabelled ? labelsFor(text, `<c:dLblPos val="outEnd"/>${SHOWN}`) : "";
      return `<c:ser>${about}<c:spPr>${colour}</c:spPr><c:invertIfNegative val="0"/>${labels}<c:cat>${names}</c:cat><c:val>${numbers}</c:val></c:ser>`;
    }
    const isJoined = one.kind !== "observation";
    const line = isJoined ? `<a:ln w="25400" cap="rnd">${colour}<a:round/></a:ln>` : NO_LINE;
    const labels = one.pointLabels ? labelsFor(text, HIDDEN, extremesOf(column)) : "";
    // Nothing leads to them, so that they would be missing.
    const alone = isJoined && !isSpanned ? column.flatMap((value, at) => (value !== null && (column[at - 1] ?? column[at + 1]) == null ? [at] : [])) : [];
    const dots = alone.map((at) => `<c:dPt><c:idx val="${at}"/><c:marker>${dot(colour)}</c:marker></c:dPt>`).join("");
    const [x, y] = kind === "scatter" ? ["xVal", "yVal"] : ["cat", "val"];
    return `<c:ser>${about}<c:spPr>${line}</c:spPr><c:marker>${isJoined ? `<c:symbol val="none"/>` : dot(colour)}</c:marker>${dots}${labels}<c:${x}>${names}</c:${x}><c:${y}>${numbers}</c:${y}><c:smooth val="0"/></c:ser>`;
  });

  const all = values.flat().filter((value) => value !== null);
  const range = hasBars ? fromZero(all) : "";
  const plots = {
    bar: ["barChart", `<c:barDir val="col"/><c:grouping val="clustered"/>`, `<c:gapWidth val="70"/><c:overlap val="-6"/>`],
    scatter: ["scatterChart", `<c:scatterStyle val="lineMarker"/>`, ""],
    line: ["lineChart", `<c:grouping val="standard"/>`, `<c:marker val="1"/>`],
  };
  const [name, before, after] = plots[kind];
  const plot = `<c:${name}>${before}<c:varyColors val="0"/>${written.join("")}${after}<c:axId val="1"/><c:axId val="2"/></c:${name}>`;
  const horizontal = acrossAxis(kind, hasDays ? places : null, kind === "scatter" ? titleOf(axis.title ?? "", size) : "", text);
  const grid = `<c:majorGridlines><c:spPr><a:ln w="6350">${faint(15)}</a:ln></c:spPr></c:majorGridlines>`;
  const vertical = `<c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/>${range}</c:scaling><c:delete val="${isLabelled ? 1 : 0}"/><c:axPos val="l"/>${isLabelled ? "" : grid}<c:numFmt formatCode="${escape(formatOf(series[0]!))}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr>${NO_LINE}</c:spPr>${text}<c:crossAx val="1"/><c:crosses val="autoZero"/><c:crossBetween val="${hasBars || axis.values === "labels" ? "between" : "midCat"}"/></c:valAx>`;
  const legend = series.length > 1 ? `<c:legend><c:legendPos val="t"/><c:overlay val="0"/>${text}</c:legend>` : "";
  const data = file.relate(path, "package", workbook);
  file.add(
    path,
    CHART_TYPE,
    `<c:chartSpace ${NAMES}><c:roundedCorners val="0"/>
<c:chart><c:autoTitleDeleted val="1"/><c:plotArea><c:layout/>${plot}${horizontal}${vertical}<c:spPr><a:noFill/></c:spPr></c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="${isSpanned ? "span" : "gap"}"/></c:chart>
<c:spPr><a:noFill/>${NO_LINE}</c:spPr>${text}<c:externalData r:id="${data}"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>`,
  );
  return path;
}

/** The points of all series as one table: the place of each row, and a column of values for each series */
function tabulate(series: readonly ChartSeries[]): { places: number[]; values: (number | null)[][] } {
  /** A series can have several points at the same place. Each gets a row. */
  const rows = new Map<string, number>();
  const columns = series.map(({ points }) => {
    const seen = new Map<number, number>();
    const column = points.map(({ x, y }): [string, number | null] => {
      const count = (seen.get(x) ?? 0) + 1;
      seen.set(x, count);
      rows.set(`${x} ${count}`, x);
      return [`${x} ${count}`, y === null ? null : Number(y)];
    });
    return new Map(column);
  });
  const sorted = [...rows].sort(([, a], [, b]) => a - b);
  return { places: sorted.map(([, x]) => x), values: columns.map((column) => sorted.map(([row]) => column.get(row) ?? null)) };
}

/** What shows a chart in a text or on a slide, by the id of the relation to it */
export const chartFrame = (id: string) =>
  `<a:graphic xmlns:a="${DRAWING}"><a:graphicData uri="${CHART}"><c:chart xmlns:c="${CHART}" xmlns:r="${RELATIONS}" r:id="${id}"/></a:graphicData></a:graphic>`;

/** Cells of the data, together with what they hold, for programs that don't open it */
function reference(kind: "str" | "num", place: string, cells: Cell[], format = ""): string {
  const points = cells.map((cell, index) => (cell === null ? "" : `<c:pt idx="${index}"><c:v>${escape(String(cell))}</c:v></c:pt>`));
  const code = format && `<c:formatCode>${escape(format)}</c:formatCode>`;
  return `<c:${kind}Ref><c:f>${place}</c:f><c:${kind}Cache>${code}<c:ptCount val="${cells.length}"/>${points.join("")}</c:${kind}Cache></c:${kind}Ref>`;
}

const stringsAt = (column: number, cells: string[]) => reference("str", cellsOf(column, cells.length), cells);
const numbersAt = (column: number, cells: (number | null)[], format: string) =>
  reference("num", cellsOf(column, cells.length), cells, format);

const shows = (value: 0 | 1) =>
  `<c:showLegendKey val="0"/><c:showVal val="${value}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/>`;
const [HIDDEN, SHOWN] = [shows(0), shows(1)];

/** The values that are written at their points: those of `extremes`, and what `others` says for the rest */
function labelsFor(text: string, others: string, extremes: { at: number; isHigh: boolean }[] = []): string {
  const single = extremes.map(
    ({ at, isHigh }) => `<c:dLbl><c:idx val="${at}"/><c:dLblPos val="${isHigh ? "t" : "b"}"/>${SHOWN}</c:dLbl>`,
  );
  return `<c:dLbls>${single.join("")}<c:spPr><a:noFill/>${NO_LINE}</c:spPr>${text}${others}</c:dLbls>`;
}

function extremesOf(values: (number | null)[]) {
  const known = values.flatMap((value, at) => (value === null ? [] : [{ value, at }]));
  if (known.length === 0) return [];
  const high = known.reduce((best, each) => (each.value > best.value ? each : best));
  const low = known.reduce((best, each) => (each.value < best.value ? each : best));
  const both = [{ at: high.at, isHigh: true }, { at: low.at, isHigh: false }];
  return (high.at === low.at ? both.slice(0, 1) : both).sort((a, b) => a.at - b.at);
}

/** Office cuts the axis if all bars are about as high, and they would look very different. */
function fromZero(values: number[]): string {
  if (values.every((value) => value >= 0)) return `<c:min val="0"/>`;
  return values.every((value) => value <= 0) ? `<c:max val="0"/>` : "";
}

/** `days` is set if the axis has days */
function acrossAxis(kind: "bar" | "scatter" | "line", days: number[] | null, title: string, text: string): string {
  const span = days ? days.at(-1)! - days[0]! : 0;
  const format = days ? (span > 300 ? "yyyy/m" : "m/d") : "General";
  const common = `<c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/>${title}<c:numFmt formatCode="${format}" sourceLinked="0"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln w="9525">${faint(50)}</a:ln></c:spPr>${text}<c:crossAx val="2"/><c:crosses val="autoZero"/>`;
  if (days) {
    // Whole weeks, if the chart is long enough
    const step = span <= NAMED_DAYS ? 1 : Math.ceil(span / NAMED_DAYS / 7) * 7;
    return `<c:dateAx>${common}<c:auto val="1"/><c:lblOffset val="100"/><c:baseTimeUnit val="days"/><c:majorUnit val="${step}"/><c:majorTimeUnit val="days"/></c:dateAx>`;
  }
  if (kind === "scatter") return `<c:valAx>${common}<c:crossBetween val="midCat"/></c:valAx>`;
  return `<c:catAx>${common}<c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`;
}

function titleOf(title: string, size: number): string {
  if (!title) return "";
  const look = `sz="${size * 100}" b="0"`;
  return `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr ${look}>${fill("tx1")}</a:defRPr></a:pPr><a:r><a:rPr lang="en-US" ${look}>${fill("tx1")}</a:rPr><a:t>${escape(title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`;
}

/** As the spreadsheet writes the numbers, if that is known */
const formatOf = ({ formatCode, points }: ChartSeries) =>
  formatCode ?? (points.every(({ y }) => y === null || Number.isInteger(Number(y))) ? "#,##0" : "General");
