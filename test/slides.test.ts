import { expect, test } from "vitest";
import { defineGraph } from "../shared/graph.ts";
import { placeSlide, wordsIn, type Placed } from "../shared/slidePlaces.ts";
import { readSlides } from "../shared/slides.ts";
import { commonRange, toSlideChart } from "../web/slideCharts.ts";
import type { SlideFigure } from "../web/slideFigures.ts";
import { JAPANESE_HEADINGS } from "./multilingual.ts";

const DECK = `# The desk is green again
For risk management
30 December

> One decision today.

## One cause makes up most of it
- Time of the volatility
- Market data

![Causes](causes.csv?bars)

> The shares add up to 100%.
> - By day

---

## Before and after
### Now
![](daily.csv?y=RTPL)
### Later
![](daily.csv?y=Corrected)

# Next steps

## Who does what
| What | Who |
|---|---|
| Change the batch | Rates |
`;

const read = (text: string) => readSlides(text).slides.map((slide) => ({ ...placeSlide(slide, new Map()), slide }));
const saysIn = (placed: Placed) =>
  placed.kind === "text"
    ? placed.nodes.map((node) => (node.type === "paragraph" ? wordsIn(node.children) : `${node.children.length} items`))
    : placed.kind === "heading"
      ? [wordsIn(placed.node.children)]
      : [placed.kind];
const wide = Array.from({ length: 9 }, (_, index) => `A${index}`);

test("each heading begins a slide, and everything has its place on it", { tags: ["PROJ-68"] }, () => {
  const { problems } = readSlides(DECK);
  const slides = read(DECK);
  expect(problems).toEqual([]);
  expect(slides.map(({ slide }) => [slide.kind, wordsIn(slide.title.children), slide.notes.length])).toEqual([
    ["cover", "The desk is green again", 1],
    ["content", "One cause makes up most of it", 1],
    ["content", "Before and after", 0],
    ["section", "Next steps", 0],
    ["content", "Who does what", 0],
  ]);
  expect(slides.map(({ placed }) => placed.flatMap(saysIn))).toEqual([
    ["For risk management\n30 December"],
    ["2 items", "figure"],
    ["Now", "figure", "Later", "figure"],
    [],
    ["table"],
  ]);
  expect(slides.some(({ isTooMuch }) => isTooMuch)).toBe(false);
});

test.each([
  ["between two words", ["Before the change goes live, both sides", "have to use the same market data every day"], " "],
  ["at a comma in Japanese", JAPANESE_HEADINGS.comma, ""],
  ["after a particle in Japanese", JAPANESE_HEADINGS.particle, ""],
])("a heading that needs two lines breaks %s", { tags: ["PROJ-68"] }, (_, lines, between) => {
  expect(read(`## ${lines.join(between)}\n\nText`).map(({ slide }) => wordsIn(slide.title.children))).toEqual([lines.join("\n")]);
});

test("a heading stays as it is where nothing is gained by breaking it", { tags: ["PROJ-68"] }, () => {
  const headings = ["Short", "Threelines ".repeat(20).trim(), "Oneword".repeat(10)];
  const titles = read(headings.map((heading) => `## ${heading}`).join("\n\n")).map(({ slide }) => wordsIn(slide.title.children));
  expect(titles).toEqual(headings);
});

const LISTS = "- One thing\n- Another one\n  - with something below it\n- And a last one";
const CHART = "![Days](days.csv?y=HPL)";

test.each([
  ["a list beside its chart", `${LISTS}\n\n${CHART}`],
  ["a chart beside its list", `${CHART}\n\n${LISTS}`],
  ["a few words above their chart", `In short.\n\n${CHART}`],
  ["a list above its diagram", `${LISTS}\n\n![](run.diagram)`],
  ["two charts beside each other", `In short.\n\n${CHART} ${CHART}`],
  ["columns below a text", `In short.\n### Now\n${LISTS}\n### Later\n${CHART}\n\nLater.`],
  ["a table with long texts", `| What | Who |\n|---|---|\n| ${"many words ".repeat(20)} | Rates |\n\nIn short.`],
])("nothing lies on anything else: %s", { tags: ["PROJ-68"] }, (_, text) => {
  const [{ placed, isTooMuch, title }] = read(`## Title\n${text}`) as [ReturnType<typeof read>[number]];
  expect(isTooMuch).toBe(false);
  const boxes = [title, ...placed];
  for (const { x, y, width, height } of boxes) {
    expect(Math.min(x, y, 960 - x - width, 500 - y - height)).toBeGreaterThanOrEqual(0);
    expect(height).toBeGreaterThan(0);
  }
  const apart = (a: (typeof boxes)[number], b: (typeof boxes)[number]) =>
    a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
  boxes.forEach((box, index) => boxes.slice(index + 1).forEach((other) => expect(apart(box, other)).toBe(true)));
});

test("a text gets smaller until it fits, and then it is too much", { tags: ["PROJ-68"] }, () => {
  const sizeOf = (count: number) => {
    const [slide] = read(`## Title\n${"- A line of the list\n".repeat(count)}`);
    return [slide!.placed[0]!.size, slide!.isTooMuch];
  };
  expect([11, 12, 14, 20].map(sizeOf)).toEqual([[18, false], [16, false], [14, false], [14, true]]);
  expect(read(`## ${"A very long title ".repeat(12)}`)[0]!.isTooMuch).toBe(true);
  expect(read(`# Cover\n${"Too many lines\n".repeat(9)}`)[0]!.isTooMuch).toBe(true);
});

test("a table from another file needs room for its rows", { tags: ["PROJ-68"] }, () => {
  const [slide] = readSlides("## Title\n![All](all.csv)\n\nIn short.").slides;
  const rows = (count: number) => Array.from({ length: count }, () => wide);
  const [few, many] = [4, 40].map((count) => placeSlide(slide!, new Map([["all.csv", rows(count)]])));
  expect(few!.placed.map(({ kind, height }) => [kind, Math.round(height)])).toEqual([["figure", 150], ["text", 26]]);
  expect([few!.isTooMuch, many!.isTooMuch]).toEqual([false, true]);
});

test("what is on no slide is named with its line", { tags: ["PROJ-68"] }, () => {
  const { slides, problems } = readSlides("Before\n\n# Cover\n\n| A |\n|---|\n\n## One\n\n```\ncode\n```\n\nText\n");
  expect(slides).toHaveLength(2);
  expect(problems).toEqual([
    { line: 1, reason: "before-first" },
    { line: 5, reason: "no-place" },
    { line: 10, reason: "no-place" },
  ]);
});

test("charts of the same file on one slide can be compared", { tags: ["PROJ-68"] }, async () => {
  const csv = "Day,Now,Later,Rate\n1,-60,-10,0.01\n2,90,20,0.02\n";
  const drawn = async (y: string, file = "daily.csv"): Promise<[string, SlideFigure]> => {
    const definition = await defineGraph({ csv, x: "Day", y: [y] });
    return [`${file}?y=${y}`, { kind: "chart", file, updatedAt: "", definition }];
  };
  const figures = new Map([await drawn("Now"), await drawn("Later"), await drawn("Rate"), await drawn("Now", "other.csv")]);
  const rangeOf = (...addresses: string[]) => {
    const [slide] = readSlides(`## Title\n${addresses.map((address) => `![](${address})`).join("\n\n")}`).slides;
    return commonRange(slide!, figures, "daily.csv");
  };
  expect(rangeOf("daily.csv?y=Now")).toBeUndefined();
  expect(rangeOf("daily.csv?y=Now", "other.csv?y=Now")).toBeUndefined();
  expect(rangeOf("daily.csv?y=Now", "daily.csv?y=Now")).toEqual({ from: -60, to: 90 });
  // The rates would be a flat line.
  expect(rangeOf("daily.csv?y=Now", "daily.csv?y=Rate")).toBeUndefined();
});

test("bars lie where their names are too long to stand side by side", { tags: ["PROJ-68"] }, async () => {
  const downOf = async (names: string[], { width = 400, bars = true } = {}) => {
    const csv = `Cause,Share\n${names.map((name) => `${name},1\n`).join("")}`;
    return toSlideChart(await defineGraph({ csv, bars }), { width, height: 300 }).axis.down;
  };
  const long = ["Time of the volatility", "Source of the market data", "Approximation"];
  expect(await downOf(["A", "B"])).toBe(false);
  expect(await downOf(long)).toBe(true);
  expect(await downOf(long, { width: 900 })).toBe(false);
  expect(await downOf(long, { bars: false })).toBe(false);
  // There is no room for all of them below each other.
  expect(await downOf(Array.from({ length: 30 }, (_, index) => `${long[0]} ${index}`))).toBe(false);
});
