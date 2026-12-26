import type { ChartDefinition } from "@ex-grid/chart";
import { z } from "zod";
import { decodeText } from "./files.ts";

const MAX_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 30_000;
const START_LENGTH = 200;

export const graphSchema = z.strictObject({
  title: z.string(),
  url: z.string().optional().describe("CSV or JSON"),
  csv: z
    .string()
    .optional()
    .describe("Data with a header row, only if it has no address. Never from memory"),
  x: z.string().optional().describe("Default: the dates"),
  y: z.array(z.string()).optional().describe("Default: all columns of numbers"),
  by: z.string().optional().describe("Column that splits the rows into lines"),
  points: z.boolean().optional().describe("Leave points unjoined"),
  extremes: z.boolean().optional().describe("Mark the highest and lowest value"),
});

type Values = Record<string, unknown>;

/**
 * Downloads data and returns it as CSV. `allow` asks the user, for the address and again
 * whenever it leads to another site. Returns null if they decline.
 */
export async function downloadCsv(
  address: string,
  allow: (url: URL) => Promise<boolean>,
  signal?: AbortSignal,
): Promise<string | null> {
  let url = parseUrl(address);
  let allowedHost: string | undefined;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    if (url.host !== allowedHost && !(await allow(url))) return null;
    allowedHost = url.host;

    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const response = await fetch(url, {
      headers: { accept: "text/csv, application/json;q=0.9, */*;q=0.1" },
      redirect: "manual",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const next = response.status >= 300 && response.status < 400 && response.headers.get("location");
    if (next) {
      url = parseUrl(next, url);
      continue;
    }
    const text = decodeText(await readBody(response));
    if (text === null) throw new Error("The data is not text");
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, START_LENGTH)}`);
    return toCsv(text);
  }
  throw new Error("Too many redirects");
}

/** What the model learns about a graph, instead of all the numbers */
export function describeGraph({ axis, series }: ChartDefinition, readAt?: string): string {
  const write = (x: number) => {
    if (axis.values === "labels") return axis.labels[x];
    return axis.values === "dates" ? dateOf(x) : String(x);
  };
  const lines = series.map(({ name, points }) => {
    const filled = points.filter(({ y }) => y !== null);
    if (filled.length === 0) return `${name}: no values`;
    const sorted = filled.toSorted((a, b) => Number(a.y) - Number(b.y));
    const [first, last, lowest, highest] = [filled[0], filled.at(-1), sorted[0], sorted.at(-1)].map(
      (point) => `${point!.y} (${write(point!.x)})`,
    );
    return `${name}: ${filled.length} values, first ${first}, last ${last}, lowest ${lowest}, highest ${highest}`;
  });
  const source = readAt ? ` Its data was read at ${readAt}.` : "";
  return `The user now sees the graph.${source}\n${lines.join("\n")}`;
}

/** Day 0 of the axis is 0001-01-01. */
function dateOf(day: number): string {
  const date = new Date("0001-01-01T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + day);
  return date.toISOString().slice(0, "yyyy-mm-dd".length);
}

/** Turns the longest table in JSON data into CSV. Anything else is taken for CSV already. */
export function toCsv(text: string): string {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    if (text.trimStart().startsWith("<")) throw new Error("This is a web page, not CSV or JSON");
    return text;
  }
  const rows = findRows(data);
  if (rows.length === 0) throw new Error(`Found no table in the data: ${text.slice(0, START_LENGTH)}`);
  const names = [...new Set(rows.flatMap(Object.keys))];
  return [names, ...rows.map((row) => names.map((name) => row[name]))]
    .map((cells) => cells.map(toCell).join(","))
    .join("\n");
}

function findRows(value: unknown): Values[] {
  if (typeof value !== "object" || value === null) return [];
  const candidates = [readRows(value), ...Object.values(value).map(findRows)];
  return candidates.reduce((longest, rows) => (rows.length > longest.length ? rows : longest));
}

/** Reads the three usual forms of tables in JSON. */
function readRows(value: object): Values[] {
  // [{ "date": "2026-01-05", "rate": 1.2 }, ...]
  if (Array.isArray(value)) return value.filter(isRecord).map(withoutNested);

  const entries = Object.entries(value);
  // { "date": ["2026-01-05", ...], "rate": [1.2, ...] }
  const columns = entries.filter(([, cells]) => Array.isArray(cells) && !cells.some(isNested));
  const [first] = columns;
  if (first && columns.length > 1 && columns.every(([, cells]) => cells.length === first[1].length)) {
    return (first[1] as unknown[]).map((_, row) =>
      Object.fromEntries(columns.map(([name, cells]) => [name, cells[row]])),
    );
  }
  // { "2026-01-05": { "rate": 1.2 }, ... } or { "2026-01-05": 1.2, ... }
  if (entries.every(([, row]) => isRecord(row) && !Object.values(row).some(isNested))) {
    return entries.map(([key, row]) => ({ key, ...row }));
  }
  if (entries.every(([, cell]) => typeof cell === "number")) {
    return entries.map(([key, value]) => ({ key, value }));
  }
  return [];
}

function withoutNested(row: Values): Values {
  return Object.fromEntries(Object.entries(row).filter(([, cell]) => !isNested(cell)));
}

function isNested(value: unknown): boolean {
  return typeof value === "object" && value !== null;
}

function isRecord(value: unknown): value is Values {
  return isNested(value) && !Array.isArray(value);
}

function toCell(value: unknown): string {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function parseUrl(address: string, base?: URL): URL {
  const url = URL.parse(address, base);
  if (!url || !["http:", "https:"].includes(url.protocol)) throw new Error("The URL is not valid");
  return url;
}

async function readBody({ body }: Response): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body ?? []) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error("The data is larger than 1 MB. Ask for less, such as a shorter period");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
