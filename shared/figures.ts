// A report in Markdown names the files of its tables, charts and diagrams, written like pictures. The app draws them.
import { isDiagram, type ChosenLook } from "./diagram.ts";
import type { Graph } from "./graph.ts";

export type Figure = {
  /** Such as files/gaps.csv */
  file: string;
  /** Of a spreadsheet. The first one by default */
  sheet?: string;
  /** How to draw it. Not set for a table or a diagram */
  chart?: Omit<Graph, "csv" | "url" | "readAt" | "formats">;
};

/** What a table or a chart is drawn from */
export type FigureData = {
  /** As a table shows them, or with all their digits for a chart */
  rows: string[][];
  /** How the spreadsheet shows the numbers of each column. Not set where nothing is known */
  formats?: (string | undefined)[];
  /** When this version of the file was saved, in ISO 8601 */
  updatedAt: string;
};

/** What a diagram in a report is drawn from */
export type DiagramData = {
  text: string;
  look?: ChosenLook;
  /** When this version of the file was saved, in ISO 8601 */
  updatedAt: string;
};

const ROOT = "https://project/";
const TABLE = /\.(?:[ct]sv|xlsx)$/i;
const PICTURE = /!\[[^\]\n]*\]\((?:<([^<>\n]+)>|([^\s()]+))\)/g;

/** Reads the address of a picture in a file of the project. null if there is neither a table nor a diagram behind it */
export function toFigure(address: string, from: string): Figure | null {
  const url = URL.parse(address, ROOT + from);
  if (!url?.href.startsWith(ROOT)) return null;
  const file = decode(url.pathname.slice(1));
  if (isDiagram(file)) return { file };
  if (!TABLE.test(file)) return null;
  // Not with URLSearchParams, which makes a space of the plus in P+L.
  const given = new Map(
    url.search.slice(1).split("&").filter(Boolean).map((part): [string, string] => {
      const [name = "", ...value] = part.split("=");
      return [name, value.join("=")];
    }),
  );
  const text = (name: string) => (given.get(name) ? decode(given.get(name)!) : undefined);
  const sheet = text("sheet");
  const isChart = [...given.keys()].some((name) => name !== "sheet");
  const chart = {
    x: text("x"),
    y: given.get("y")?.split(",").map(decode),
    by: text("by"),
    bars: given.has("bars"),
    points: given.has("points"),
    extremes: given.has("extremes"),
  };
  return { file, ...(sheet && { sheet }), ...(isChart && { chart }) };
}

/** The same for a place that has only charts */
export function toChart(address: string, from: string): (Figure & Required<Pick<Figure, "chart">>) | null {
  const figure = toFigure(address, from);
  return figure && !isDiagram(figure.file) ? { ...figure, chart: figure.chart ?? {} } : null;
}

/** All figures in a text in Markdown, `from` being its file */
export function figuresIn(text: string, from: string): Figure[] {
  return [...text.matchAll(PICTURE)].flatMap(([, quoted, plain]) => toFigure(quoted ?? plain!, from) ?? []);
}

/** The data of a chart, as `defineGraph` takes it */
export function toGraph({ rows, formats }: FigureData, chart: Figure["chart"]): Graph {
  const quote = (cell: string) => (/[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);
  return { ...chart, csv: rows.map((cells) => cells.map(quote).join(",")).join("\n"), formats };
}

/** Without the escapes of an address. A percent sign that is none stays. */
export function decode(text: string): string {
  return text.replace(/(?:%[\da-f]{2})+/gi, (escaped) => {
    try {
      return decodeURIComponent(escaped);
    } catch {
      return escaped;
    }
  });
}
