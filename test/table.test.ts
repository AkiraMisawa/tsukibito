import { builtInLabelIds } from "@ex-grid/core";
import type { ComponentProps } from "react";
import type { ExtraProps } from "react-markdown";
import { expect, test } from "vitest";
import { en } from "../shared/locales/en.ts";
import { formatNumber, readTable } from "../web/table.ts";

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

test("has words only for labels that the grid knows", { tags: ["SCREEN-5"] }, () => {
  const known = builtInLabelIds();
  expect(Object.keys(en.grid).filter((id) => !known.includes(id))).toEqual([]);
});
