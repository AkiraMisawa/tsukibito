// Turns the data of a graph into what ExChart draws. The server checks it with this and the UI draws it.
import {
  ChartDefinition,
  type ChartAxisOptions,
  type ChartSeriesOptions,
} from "@ex-grid/chart";
import {
  decimalToNumber,
  readCsvSnapshot,
  suggestCsvSchema,
  ticksText,
  type Snapshot,
  type SnapshotColumn,
} from "@ex-grid/data";

export type Graph = {
  /** The data, with a header row */
  csv: string;
  /** Where the app read the data. Without it, the AI wrote the data itself */
  url?: string;
  /** When the app read it (ISO 8601) */
  readAt?: string;
  /** The column across. The first one with dates by default, or else the first one */
  x?: string;
  /** The columns to draw. All others that have only numbers by default */
  y?: string[];
  /** A column whose values split the rows into separate lines */
  by?: string;
  /** Whether the points stay unjoined */
  points?: boolean;
  /** Whether each value is a bar from zero */
  bars?: boolean;
  /** Whether the highest and lowest value of each line are marked */
  extremes?: boolean;
  /** How the numbers of each column are written, in the code of spreadsheets, if that is known */
  formats?: (string | undefined)[];
};

/** The codes that ExChart is sure to take, such as #,##0.00 and 0.0% */
const NUMBER_FORMAT = /^(?:#,##)?0(?:\.0+)?%?$/;
const MAX_LINES = 20;
/** Error messages go to the model, so they must not grow with the data */
const MAX_LISTED = 40;
const TICKS_PER_DAY = 864_000_000_000n;
/** To look at every row before deciding what a column holds */
const ALL_ROWS = Number.MAX_SAFE_INTEGER;

/** Throws an error that says why if the data can't be drawn this way. */
export async function defineGraph(graph: Graph): Promise<ChartDefinition> {
  const { csv, x, y, by, points: unjoined, bars, extremes, formats = [] } = graph;
  const table = await readTable(csv);
  const across = x
    ? findColumn(table, x)
    : (table.columns.find(({ kind }) => kind === "date") ?? table.columns[0]!);
  const splitting = by ? findColumn(table, by) : undefined;
  const values = y
    ? y.map((name) => findColumn(table, name))
    : table.columns.filter((column) => isNumeric(column) && ![across, splitting].includes(column));
  if (values.length === 0) throw new Error(`No numbers to draw. ${listColumns(table)}`);

  const { axis, positions } = readAxis(across, table.rowCount);
  const rows = positions.flatMap((position, row) => (position === null ? [] : { position, row }));
  const lines = Map.groupBy(rows, ({ row }) => (splitting ? readText(splitting, row) : ""));

  const count = lines.size * values.length;
  if (count > MAX_LINES) {
    throw new Error(`That makes ${count} lines, but ${MAX_LINES} is the limit. Choose other columns`);
  }

  const series = [...lines].flatMap(([line, rows]) =>
    values.map((column): ChartSeriesOptions => {
      const name = [line, !line || values.length > 1 ? column.name : ""].filter(Boolean).join(" ");
      const formatCode = formats[table.columns.indexOf(column)];
      return {
        id: name,
        name,
        kind: bars ? "amount" : unjoined ? "observation" : "level",
        // Rates and prices would look flat. The axis shows that it is cut.
        ...(!bars && { fromZero: false }),
        ...(formatCode && NUMBER_FORMAT.test(formatCode) && { formatCode }),
        points: rows
          .map(({ position, row }) => ({ x: position, y: readNumber(column, row) }))
          .sort((a, b) => a.x - b.x),
        ...(extremes && { pointLabels: { at: ["highest", "lowest"] } }),
      };
    }),
  );
  return new ChartDefinition({ axis, series });
}

async function readTable(csv: string): Promise<Snapshot> {
  const file = new TextEncoder().encode(csv);
  const { schema } = await suggestCsvSchema(file, { rows: ALL_ROWS });
  const table = await readCsvSnapshot(schema, file);
  if (table.rowCount === 0) throw new Error("The data has no rows below its header");
  return table;
}

/** Places dates and numbers in proportion, and everything else one after the other. */
function readAxis(column: SnapshotColumn, rowCount: number) {
  const rows = Array.from({ length: rowCount }, (_, row) => row);
  const title = column.name;

  if (isNumeric(column)) {
    const axis: ChartAxisOptions = { values: "numbers", title };
    return { axis, positions: rows.map((row) => readNumber(column, row)) };
  }
  // The axis places days, not times.
  if (column.kind === "date" && rows.every((row) => (column.valueAt(row) ?? 0n) % TICKS_PER_DAY === 0n)) {
    // Short labels, over the month or the year they stand in. Of full dates, only one or two fit.
    const axis: ChartAxisOptions = { values: "dates", title, grouped: true };
    const positions = rows.map((row) => {
      const ticks = column.valueAt(row);
      return ticks === null ? null : Number(ticks / TICKS_PER_DAY);
    });
    return { axis, positions };
  }
  const texts = rows.map((row) => readText(column, row));
  const labels = [...new Set(texts)];
  const places = new Map(labels.map((label, index) => [label, index]));
  const axis: ChartAxisOptions = { values: "labels", title, labels };
  return { axis, positions: texts.map((text) => places.get(text)!) };
}

function findColumn(table: Snapshot, name: string): SnapshotColumn {
  const column = table.columns.find((column) => column.name === name);
  if (!column) throw new Error(`There is no column "${name}". ${listColumns(table)}`);
  return column;
}

function listColumns(table: Snapshot): string {
  const names = table.columns.map(({ name, kind }) => `${name} (${kind})`);
  return `Columns: ${names.slice(0, MAX_LISTED).join(", ")}${names.length > MAX_LISTED ? ", ..." : ""}`;
}

function isNumeric({ kind }: SnapshotColumn): boolean {
  return kind === "integer" || kind === "decimal" || kind === "double";
}

function readNumber(column: SnapshotColumn, row: number): number | null {
  if (column.isBlank(row)) return null;
  switch (column.kind) {
    case "integer":
      return Number(column.valueAt(row));
    case "decimal":
      return decimalToNumber(column.valueAt(row)!);
    case "double":
      return column.valueAt(row);
    default:
      throw new Error(`The column "${column.name}" has values that are not numbers`);
  }
}

function readText(column: SnapshotColumn, row: number): string {
  if (column.isBlank(row)) return "";
  if (column.kind === "date") return ticksText(column.valueAt(row)!).replace("T", " ");
  return isNumeric(column) ? String(readNumber(column, row)) : String(column.valueAt(row));
}
