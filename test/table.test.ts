import type { ComponentProps } from "react";
import type { ExtraProps } from "react-markdown";
import { expect, test } from "vitest";
import { copyCells, numberFormat } from "../web/copying.ts";
import { formatNumber, readTable, type NumberStyle } from "../web/table.ts";

type Element = NonNullable<(ComponentProps<"table"> & ExtraProps)["node"]>;

const element = (tagName: string, children: Element["children"]): Element => ({
  type: "element",
  tagName,
  properties: {},
  children,
});
const row = (tagName: string, cells: (string | Element)[]) =>
  element(
    "tr",
    cells.map((cell) =>
      element(tagName, [typeof cell === "string" ? { type: "text", value: cell } : cell]),
    ),
  );
const table = (header: string[], ...rows: (string | Element)[][]) =>
  element("table", [
    element("thead", [row("th", header)]),
    element("tbody", rows.map((cells) => row("td", cells))),
  ]);

/** What the grid shows for a column of these values, or null if they are not numbers */
function shown(...values: string[]): (string | null)[] | null {
  const read = readTable(table(["Name", "Value"], ...values.map((value) => ["a", value])));
  const style = read?.columns[1]?.number;
  if (!style) return null;
  return read.rows.map(({ numbers }) => numbers[1] == null ? null : formatNumber(numbers[1], style));
}

test("shows numbers as they were written", { tags: ["SCREEN-7"] }, () => {
  for (const values of [
    ["1,234,567", "-890", "0"],
    ["12.50", "0.75"],
    ["+1.2%", "-3.4%"],
    ["$5", "$1,200"],
    ["156.32 JPY", "0.01 JPY"],
    ["2025", "2026"],
  ]) {
    expect(shown(...values)).toEqual(values);
  }
});

test("aligns decimals, reads the minus sign and leaves blanks empty", { tags: ["SCREEN-7"] }, () => {
  expect(shown("1.5", "\u22122", "-", "")).toEqual(["1.5", "-2.0", null, null]);
});

test("does not take other text for numbers", { tags: ["SCREEN-7"] }, () => {
  expect(shown("1", "about 2")).toBeNull();
  expect(shown("5%", "$5")).toBeNull();
  expect(shown("0012", "0013")).toBeNull();
  expect(shown("2026-12-26")).toBeNull();
  expect(shown("1234567890123456789")).toBeNull();
  expect(shown("-", "")).toBeNull();
});

test("leaves tables with links as they are", { tags: ["SCREEN-7"] }, () => {
  const bold = element("strong", [{ type: "text", value: "Total" }]);
  const link = element("a", [{ type: "text", value: "Source" }]);
  expect(readTable(table(["Name", "Value"], [bold, "1"]))?.rows[0]?.texts).toEqual(["Total", "1"]);
  expect(readTable(table(["Name", "Value"], [link, "1"]))).toBeNull();
});

const STYLE: NumberStyle = { prefix: "", suffix: "", decimals: 0, grouped: false, signed: false };

test("spreadsheets get the exact number and its format", { tags: ["SCREEN-20"] }, () => {
  const copied = (number: number, style: Partial<NumberStyle>) => {
    const shown = { ...STYLE, ...style };
    const cell = { text: formatNumber(number, shown), number };
    return copyCells([{ header: "Value", number: shown }], [[cell]], false).html;
  };
  const amount = copied(1284299.8731, { grouped: true });
  expect(amount).toContain(">1,284,300</td>");
  expect(amount).toContain('x:num="1284299.8731"');
  expect(amount).toContain(String.raw`mso-number-format:"\#\,\#\#0"`);
  expect(amount).toContain("{&#34;1&#34;:3,&#34;3&#34;:1284299.8731}");
  // A percentage is a hundredth for a spreadsheet, without the error of a division.
  const percentage = copied(1.16, { suffix: "%", decimals: 2 });
  expect(percentage).toContain(">1.16%</td>");
  expect(percentage).toContain('x:num="0.0116"');
  expect(percentage).toContain(String.raw`mso-number-format:"0\.00%"`);
  expect(copied(5, { prefix: "$" })).toContain(String.raw`"\0022\$\0022 0\;`);
});

test("a format shows a number like the app", { tags: ["SCREEN-20"] }, () => {
  expect(numberFormat({ ...STYLE, suffix: " JPY", decimals: 1 })).toBe('0.0" JPY"');
  expect(numberFormat({ ...STYLE, prefix: "$", grouped: true })).toBe('"$"#,##0;"$"-#,##0;"$"#,##0');
  expect(numberFormat({ ...STYLE, suffix: "%", signed: true })).toBe("+0%;-0%;0%");
});

test("spreadsheets make nothing else of a text", { tags: ["SCREEN-20"] }, () => {
  const isKept = (text: string) =>
    copyCells([{ header: "Text" }], [[{ text, number: null }]], false).html.includes('"\\@"');
  for (const text of ["007", "1-2", "MAR1", "1E5", "=1+2", "+x", "4.8.1", "12345678901234567"]) {
    expect([text, isKept(text)]).toEqual([text, true]);
  }
  for (const text of ["Pear", "1,200", "-3.5%", "2026-12-28", ""]) {
    expect([text, isKept(text)]).toEqual([text, false]);
  }
  const { html, text } = copyCells([{ header: "A" }], [[{ text: 'a <b>\t"', number: null }]], true);
  expect(html).toContain("a &#60;b&#62;");
  expect(text).toBe('A\r\n"a <b>\t"""\r\n');
});
