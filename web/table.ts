import type { ExtraProps } from "react-markdown";

type Element = NonNullable<ExtraProps["node"]>;
type ElementContent = Element["children"][number];

export type TableColumn = {
  header: string;
  /** Set if every value in the column is a number of the same unit */
  number: NumberStyle | null;
};

export type TableRow = { texts: string[]; numbers: (number | null)[] };

export type Table = { columns: TableColumn[]; rows: TableRow[] };

export type NumberStyle = {
  prefix: string;
  suffix: string;
  decimals: number;
  grouped: boolean;
  /** Whether positive numbers carry a plus sign */
  signed: boolean;
};

/** Elements that can be shown as plain text without losing anything that matters */
const TEXT_ELEMENTS = new Set(["strong", "em", "code", "del"]);

const NUMBER = new RegExp(
  [
    /^(?<prefix>\p{Sc}?)/u,
    /(?<sign>[+\-\u2212]?)/u,
    /(?<whole>0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.(?<fraction>\d+))?/u,
    /(?<suffix>\s?(?:%|\p{Sc}|\p{L}{1,4})?)$/u,
  ]
    .map(({ source }) => source)
    .join(""),
  "u",
);
const BLANK = /^[-\u2013\u2014]?$/;
/** More digits than this can't be kept exactly in a number */
const MAX_DIGITS = 15;

/** Reads a table of a reply. Returns null if it has no numbers or if plain text would lose links. */
export function readTable(table: Element): Table | null {
  const [header, ...body] = elements(table, "tr").map((row) => [
    ...elements(row, "th"),
    ...elements(row, "td"),
  ]);
  if (!header || body.length === 0) return null;

  const headers = header.map(readText);
  const rows = body.map((cells) => cells.map(readText));
  if ([headers, ...rows].flat().includes(null)) return null;
  const found = toTable(headers as string[], rows as string[][]);
  return found.columns.some(({ number }) => number) ? found : null;
}

/** Finds the columns whose texts are all numbers. Rows may have fewer texts than there are headers. */
export function toTable(headers: string[], rows: string[][]): Table {
  const columns = headers.map((header, index) => {
    const values = rows.map((texts) => texts[index] ?? "");
    return { header, values, ...readNumbers(values) };
  });
  return {
    columns: columns.map(({ header, number }) => ({ header, number })),
    rows: rows.map((_, row) => ({
      texts: columns.map(({ values }) => values[row]!),
      numbers: columns.map(({ numbers }) => numbers[row] ?? null),
    })),
  };
}

export function formatNumber(value: number, style: NumberStyle): string {
  const { prefix, suffix, decimals, grouped, signed } = style;
  const digits = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: grouped,
  });
  const sign = value < 0 ? "-" : signed && value > 0 ? "+" : "";
  return `${prefix}${sign}${digits}${suffix}`;
}

function readNumbers(texts: string[]): { number: NumberStyle | null; numbers: (number | null)[] } {
  const notNumbers = { number: null, numbers: [] };
  const filled = texts.filter((text) => !BLANK.test(text));
  const matches = filled.map((text) => NUMBER.exec(text)?.groups);
  const [first] = matches;
  if (!first) return notNumbers;

  const { prefix = "", suffix = "" } = first;
  const same = matches.every(
    (match) =>
      match &&
      match.prefix === prefix &&
      match.suffix === suffix &&
      `${match.whole}${match.fraction ?? ""}`.replaceAll(",", "").length <= MAX_DIGITS,
  );
  if (!same) return notNumbers;

  const parse = (text: string) => {
    const { sign, whole, fraction = "0" } = NUMBER.exec(text)!.groups!;
    const size = Number(`${whole!.replaceAll(",", "")}.${fraction}`);
    return sign === "-" || sign === "\u2212" ? -size : size;
  };
  return {
    number: {
      prefix,
      suffix,
      decimals: Math.max(...matches.map((match) => match!.fraction?.length ?? 0)),
      grouped: matches.some((match) => match!.whole!.includes(",")),
      signed: matches.some((match) => match!.sign === "+"),
    },
    numbers: texts.map((text) => (BLANK.test(text) ? null : parse(text))),
  };
}

function elements(parent: Element, name: string): Element[] {
  return parent.children.flatMap((child) => {
    if (child.type !== "element") return [];
    return child.tagName === name ? [child] : elements(child, name);
  });
}

/** The text of a cell, or null if it has something other than text, such as a link. */
function readText(cell: Element): string | null {
  const read = (node: ElementContent): string | null => {
    if (node.type === "text") return node.value;
    if (node.type !== "element" || !TEXT_ELEMENTS.has(node.tagName)) return null;
    return join(node.children.map(read));
  };
  return join(cell.children.map(read))?.trim() ?? null;
}

function join(parts: (string | null)[]): string | null {
  return parts.includes(null) ? null : parts.join("");
}
