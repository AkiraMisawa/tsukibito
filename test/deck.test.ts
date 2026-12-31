import { expect, test } from "vitest";
import { readDiagram, usualLooks, type DiagramLook } from "../shared/diagram.ts";
import { defineGraph } from "../shared/graph.ts";
import { placeSlide } from "../shared/slidePlaces.ts";
import { readSlides } from "../shared/slides.ts";
import { writeDeck } from "../web/office/deck.ts";
import { plainDeck } from "../web/office/slideParts.ts";
import { tablesOf, type SlideFigure } from "../web/slideFigures.ts";
import { openOffice, shapesIn } from "./office.ts";

const about = { file: "files/gaps.csv", updatedAt: "2026-12-30T01:00:00.000Z" };
const GAPS = [["Desk", "Gap"], ["Rates", "4"], ["Credit", "-7"]];
const chart = async (csv: string, more = {}): Promise<SlideFigure> => ({ ...about, kind: "chart", definition: await defineGraph({ csv, ...more }) });
const NIGHT = `# The nightly run
stage Input, outside
  market Market data | by day
stage Compute
  worker Risk run x8 | all desks | Python
stage Check
  check Report
market -> worker | prices
worker -> check
main market worker
chart check days.csv?x=Day&y=RTPL
`;

/** What the file has for a text, with these figures by their addresses */
function write(text: string, figures: Record<string, SlideFigure> = {}) {
  const { slides } = readSlides(text);
  const known = new Map(Object.entries(figures));
  const sourceOf = ({ file }: { file: string }) => `From ${file}`;
  const bytes = writeDeck({ frame: plainDeck(), slides, figures: known, sourceOf, missing: ({ url }, reason) => `No ${url}: ${reason}` });
  const { parts, xml } = openOffice(bytes);
  const layoutOf = (number: number) => /slideLayout(\d)/.exec(xml(`ppt/slides/_rels/slide${number}.xml.rels`))![1];
  const placed = slides.map((slide) => placeSlide(slide, tablesOf(known)));
  return { parts, xml, placed, layoutOf, slide: (number: number) => shapesIn(xml(`ppt/slides/slide${number}.xml`)) };
}

test("titles and texts of slides stand in the layouts of PowerPoint", { tags: ["PROJ-70"] }, () => {
  const { slide, xml, layoutOf } = write(`# Green & "good"
For risk
30 December

> Only **one** decision, see [the rules](https://example.com/?a=1&b=2).
> - Now

## What is left
Three things:
1. Move the *time*
   - at once
   - [x] asked
2. ~~Wait~~ for \`run.py\`

## Who
### Rates
- One
### Credit
Nobody

# Later
`);
  expect([1, 2, 3, 4].map(layoutOf)).toEqual(["1", "2", "2", "1"]);
  expect(slide(1)).toEqual([
    { name: "Title", place: 'type="ctrTitle"', says: ['Green & "good"'] },
    { name: "Subtitle", place: 'type="subTitle" idx="1"', says: ["For risk\n30 December"] },
  ]);
  expect(slide(2).map(({ place, says }) => [place, says])).toEqual([
    ['type="title"', ["What is left"]],
    ['idx="1"', ["Three things:", "Move the time", "at once", "\u2611 asked", "Wait for run.py"]],
    ['type="sldNum" sz="quarter" idx="12"', ["\u2039#\u203A"]],
  ]);
  expect(slide(3).map(({ name, says }) => [name, says.join()])).toEqual([
    ["Title", "Who"], ["Text", "Rates"], ["Text", "One"], ["Text", "Credit"], ["Text", "Nobody"], ["Slide number", "\u2039#\u203A"],
  ]);
  const lists = xml("ppt/slides/slide2.xml");
  expect(lists.match(/<a:buAutoNum type="arabicPeriod" startAt="1"\/>/g)).toHaveLength(2);
  expect(lists).toMatch(/lvl="1"><\/a:pPr><a:r><a:rPr[^>]*><\/a:rPr><a:t>at once/);
  expect(lists).toMatch(/i="1"[^>]*><\/a:rPr><a:t>time</);
  expect(lists).toMatch(/strike="sngStrike"><\/a:rPr><a:t>Wait</);
  expect(lists).toContain('<a:latin typeface="Consolas"/></a:rPr><a:t>run.py<');

  // What the speaker says, with a link that belongs to the notes
  expect(shapesIn(xml("ppt/notesSlides/notesSlide1.xml")).at(-1)!.says).toEqual(["Only one decision, see the rules.", "Now"]);
  expect(xml("ppt/notesSlides/_rels/notesSlide1.xml.rels")).toContain('Target="https://example.com/?a=1&amp;b=2" TargetMode="External"');
  expect(xml("[Content_Types].xml")).not.toContain("notesSlide2");
});

test("tables, charts and diagrams stay what they are, where the app has them", { tags: ["PROJ-70"] }, async () => {
  const look: DiagramLook = { ...usualLooks.show, charts: true };
  const days = "Day,HPL,RTPL\n2026-12-01,4,5\n2026-12-02,,2\n2026-12-03,7.5,3\n";
  const definition = await defineGraph({ csv: days, y: ["RTPL"] });
  const drawn = (look: DiagramLook): SlideFigure => ({
    ...{ ...about, file: "files/night.diagram", kind: "diagram", diagram: readDiagram(NIGHT).diagram, look },
    charts: new Map([["days.csv?x=Day&y=RTPL", definition]]),
  });
  const { slide, xml, placed, parts } = write(
    `## All
![Gaps](gaps.csv)

| Desk | **Note** |
|---|---|
| Rates | see [it](https://example.com) |
| Credit | |

## Charts
![HPL](a.csv) ![RTPL](b.csv)

> Look at both.

## Bars
![](bars.csv)

## Run
![](night.diagram)

## Stages
![](stages.diagram)

## Lost
![Lost](lost.csv)
`,
    {
      "gaps.csv": { ...about, kind: "table", rows: GAPS },
      "a.csv": await chart(days, { y: ["HPL"] }),
      "b.csv": await chart(days, { y: ["RTPL"] }),
      "bars.csv": await chart(`Cause,Share\n${Array.from({ length: 9 }, (_, row) => `A cause with a long name ${row},${row}`).join("\n")}\n`, { bars: true }),
      "night.diagram": drawn({ ...look, colours: "main" }),
      "stages.diagram": drawn({ ...look, colours: "stage" }),
      "lost.csv": { kind: "none", reason: "gone" },
    },
  );

  const [title, caption, table, other] = slide(1);
  expect([title, caption, table, other].map((shape) => shape!.says)).toEqual([
    ["All"], ["Gaps"], GAPS.flat(), ["Desk", "Note", "Rates", "see it", "Credit", ""],
  ]);
  // Below its title, in the place that the app gives it
  const [figure, second] = placed[0]!.placed.map(({ x, y }) => [x, Math.round(y)]);
  expect([caption!.box!.slice(0, 2), other!.box!.slice(0, 2)]).toEqual([figure, second]);
  expect(xml("ppt/slides/slide1.xml").match(/<a:pPr algn="r"\/>/g)).toHaveLength(3);

  // Both charts are of the same file, so that they have the same axis.
  expect(slide(2).map(({ name }) => name)).toEqual(["Title", "Text", "HPL", "Text", "RTPL", "Slide number"]);
  const [left, right, bars, small, hued] = [1, 2, 3, 4, 5].map((number) => xml(`ppt/charts/chart${number}.xml`));
  for (const each of [left, right]) expect(each).toContain('<c:max val="8"/><c:min val="2"/>');
  expect(right).toContain("<c:v>5</c:v>");
  expect(Object.keys(parts)).toContain("ppt/embeddings/chart5.xlsx");
  // Names that are too long to stand side by side stand below each other, the first one on top.
  expect(bars).toContain('<c:barDir val="bar"/>');
  expect(bars).toContain('<c:orientation val="maxMin"/>');
  // Where the numbers are from, once for both
  const notes = [1, 2].map((number) => shapesIn(xml(`ppt/notesSlides/notesSlide${number}.xml`)).at(-1)!.says);
  expect(notes).toEqual([["From files/gaps.csv"], ["Look at both.", "From files/gaps.csv"]]);

  const run = slide(4);
  expect(run.map(({ name, says }) => says.join(" / ") || name)).toEqual([
    ...["Run", "Input (line)", "Input", "Compute (line)", "Compute", "Check (line)", "Check", "Arrow", "prices", "prices"],
    ...["Market data / by day", "Risk run (behind)", "Risk run \u00D78 / all desks", "Report", "Report", "\u2039#\u203A"],
  ]);
  // Nothing of it stands outside of the slide or on its title.
  for (const { box } of run) if (box) expect(Math.min(box[0]!, box[1]! - 100, 960 - box[0]! - box[2]!, 500 - box[1]! - box[3]!)).toBeGreaterThanOrEqual(0);
  const coloursIn = (chart: string) => [...new Set([...chart.matchAll(/val="(accent\d)"/g)].map(([, name]) => name))];
  expect([small, hued].map((chart) => coloursIn(chart!))).toEqual([["accent1"], ["accent2"]]);
  expect(coloursIn(xml("ppt/slides/slide5.xml"))).toEqual(["accent1", "accent2"]);

  expect(slide(6)[1]!.says).toEqual(["No lost.csv: gone"]);
});
