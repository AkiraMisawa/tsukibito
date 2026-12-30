import { expect, test } from "vitest";
import { splitOutput } from "../web/outputTables.ts";

/** The parts of an output, with its tables as their headers and rows */
const read = (...lines: string[]) =>
  splitOutput(lines.join("\n")).map((part) => {
    return typeof part === "string" ? part : [part.columns.map(({ header }) => header), ...part.rows.map(({ texts }) => texts)];
  });

const PRICES = [
  ["trade", "before", "after"],
  ["swap", "1.20", "1.20"],
  ["cap", "0.31", "0.32"],
];

test("the tables in an output are found, however their lines are drawn", { tags: ["DEV-42"] }, () => {
  const markdown = ["| trade | before | after |", "|---|---:|:---:|", "| swap | 1.20 | 1.20 |", "| cap | 0.31 | 0.32 |"];
  expect(read("Compared:", "", ...markdown, "", "Done", "")).toEqual(["Compared:", PRICES, "Done"]);
  expect(read(...markdown.map((line) => line.slice(1, -1)))).toEqual([PRICES]);
  expect(read(...markdown.toSpliced(3, 0, "|---|---|---|"))).toEqual([PRICES]);
  expect(read(" trade | before | after ", "-------+--------+-------", " swap  |   1.20 |  1.20", " cap   |   0.31 |  0.32", "(2 rows)")).toEqual([
    PRICES,
    "(2 rows)",
  ]);
  const rule = "+-------+--------+-------+";
  const [head, , swap, cap] = markdown as [string, string, string, string];
  expect(read(rule, head, rule, swap, cap, rule)).toEqual([PRICES]);
  // With a line between all rows, and a double one below the headers
  expect(read(rule, head, rule.replaceAll("-", "="), swap, rule, cap, rule)).toEqual([PRICES]);
  // console.table
  const boxed = (left: string, crossing: string, right: string) => left + ["", "", ""].map(() => "\u2500".repeat(8)).join(crossing) + right;
  const drawn = [
    boxed("\u250c", "\u252c", "\u2510"),
    head.replaceAll("|", "\u2502"),
    boxed("\u251c", "\u253c", "\u2524"),
    ...[swap, cap].map((line) => line.replaceAll("|", "\u2502")),
    boxed("\u2514", "\u2534", "\u2518"),
  ];
  expect(read(...drawn, "", ...markdown)).toEqual([PRICES, PRICES]);
});

test("empty cells and bars in a cell stay in their columns", { tags: ["DEV-42"] }, () => {
  expect(read("| trade | note |", "|---|---|", "| swap | |", "| | a \\| b |")).toEqual([
    [
      ["trade", "note"],
      ["swap", ""],
      ["", "a | b"],
    ],
  ]);
});

test("what isn't surely a table stays text", { tags: ["DEV-42"] }, () => {
  for (const lines of [
    ["trade,before,after", "swap,1.20,1.20"],
    ["cat a | grep b", "c | d"],
    ["Results", "-------", "2 passed"],
    ["| trade | before |", "|---|---|", "2 passed"],
    ["| trade | before |", "|---|---|---|", "| swap | 1.20 | 1.20 |"],
    ["| trade | before |", "|---|---|---|", "| swap | 1.20 |"],
    ["| trade |", "|---|", "| swap |"],
    ["|---|---|", "+---+---+"],
  ]) {
    expect(read(...lines)).toEqual([lines.join("\n")]);
  }
  // A line with other columns ends it.
  expect(read("a | b", "--|--", "1 | 2", "1 | 2 | 3")).toEqual([
    [
      ["a", "b"],
      ["1", "2"],
    ],
    "1 | 2 | 3",
  ]);
  expect(read("")).toEqual([]);
});
