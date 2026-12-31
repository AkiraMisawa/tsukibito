import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { page } from "./browser.ts";
import { openOffice, paragraphsIn } from "./office.ts";
import { begin, keep, pane, talk, versions } from "./results.ts";

const GAPS = "Desk,Gap\nRates,4\nCredit,-7\n";
const DAYS = "Day,HPL,RTPL\n2026-12-01,4,5\n2026-12-02,,2\n2026-12-03,7.5,3\n";
const NIGHT = `# The nightly run
stage Input
  market Market data
stage Compute
  worker Risk run
market -> worker
chart worker days.csv?x=Day&y=RTPL
`;
const TEXTS = `# Gaps & causes

Credit has the **larger**
gap[^why], see [the page](https://example.com/?a=1&b=2), [the days][days] and ![a photo](photo.png).

## What to do

3. Move the *time*
   - at once
   - [x] asked

     twice
4. ~~Wait~~ for \`run.py\`

> Nobody has checked this.

| Desk | Limit | Note |
|:--|--:|---|
| **Rates** | 1,000 | open |

\`\`\`
one
  two
\`\`\`

---

<b>End</b>

[^why]: Its prices come *later*.

[days]: days.csv
`;

/** Saves what the menu offers under this name. */
async function saveAs(name: string) {
  await pane().getByRole("button", { name: "Hand over" }).click();
  const saved = page.waitForEvent("download");
  await pane().getByRole("button", { name: `Save ${name}` }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toBe(name);
  await page.keyboard.press("Escape");
  const { parts, xml } = openOffice(readFileSync(await download.path()));
  return { parts, xml, text: xml("word/document.xml") };
}

const openReport = () => talk().getByRole("link", { name: /report\.md/ }).click();

test("a report becomes a Word file with everything in its text", { tags: ["PROJ-67", "PROJ-43"] }, async () => {
  await begin(keep("report.md", TEXTS));
  await openReport();
  const { text, xml } = await saveAs("report.docx");
  expect(paragraphsIn(text)).toEqual([
    "Title: Gaps & causes",
    "Credit has the larger gap1, see the page, the days and a photo.",
    "Heading1: What to do",
    ...["Move the time", "at once", "\u2611 asked", "twice", "Wait for run.py"],
    "Quote: Nobody has checked this.",
    ...["Desk", "Limit", "Note", "Rates", "1,000", "open", ""],
    ...["one", "  two"],
    "",
    "<b>End</b>",
    ...["", "Its prices come later."],
  ]);
  expect(text).toMatch(/<w:b\/><\/w:rPr><w:t [^>]*>larger</);
  expect(text).toMatch(/<w:vertAlign w:val="superscript"\/><\/w:rPr><w:t [^>]*>1</);
  // The numbers in the second column stand below each other.
  expect(text.match(/<w:jc w:val="right"\/>/g)).toHaveLength(2);
  const links = xml("word/_rels/document.xml.rels").match(/Target="[^"]*" TargetMode="External"/g);
  expect(links).toEqual(['Target="https://example.com/?a=1&amp;b=2" TargetMode="External"']);
  // A list begins where it does in the text, and the notes at one.
  const lists = xml("word/numbering.xml");
  expect([...lists.matchAll(/<w:startOverride w:val="(\d+)"/g)].map(([, start]) => start)).toEqual(["3", "1"]);
});

test("a Word file has the figures of a report, to go on with", { tags: ["PROJ-67", "PROJ-66"] }, async () => {
  const many = `Row,Value\n${Array.from({ length: 1200 }, (_, row) => `${row + 1},${row}`).join("\n")}\n`;
  const report = `## By desk

![Gaps](gaps.csv)

![Both ways](days.csv?x=Day&y=HPL,RTPL&extremes)

![Bars](gaps.csv?bars)

![Points](many.csv?x=Row&y=Value&points)

![](night.diagram)

![Many](many.csv)

![Lost](lost.csv)

## Next
`;
  const files = [keep("days.csv", DAYS), keep("many.csv", many), keep("night.diagram", NIGHT), keep("gaps.csv", GAPS)];
  await begin(...files, keep("report.md", report), keep("gaps.csv", GAPS.replace("4", "5")), keep("report.md", `${report}\nMore\n`));
  await openReport();
  const { text, parts, xml } = await saveAs("report.docx");
  const written = paragraphsIn(text);
  const time = "\\w{3} \\d+, \\d{4}, \\d+:\\d\\d [AP]M";
  expect(written.slice(0, 9)).toEqual(["Heading2: By desk", "Caption: Gaps", "Desk", "Gap", "Rates", "5", "Credit", "-7", ""]);
  expect(written[9]).toMatch(new RegExp(`^Source: gaps\\.csv, ${time}$`));
  expect(written).toContain("100");
  expect(written).not.toContain("101");
  expect(written.at(-4)).toMatch(new RegExp(`^Source: many\\.csv, ${time}\\. The first 100 of 1200 rows$`));
  expect(written.slice(-3)).toEqual([
    `Source: Could not show "Lost": files/lost.csv doesn't exist any more.`,
    "Heading2: Next",
    "More",
  ]);

  const [lines, bars, points] = [1, 2, 3].map((number) => xml(`word/charts/chart${number}.xml`));
  expect(lines).toContain("<c:lineChart>");
  expect([...lines!.matchAll(/<c:v>([^<]*)/g)].map(([, value]) => value)).toEqual([
    ...["HPL", "46357", "46358", "46359", "4", "7.5"],
    ...["RTPL", "46357", "46358", "46359", "5", "2", "3"],
  ]);
  // A missing value is a gap, and what stands alone beside it is a dot.
  expect(lines).toContain('<c:dispBlanksAs val="gap"/>');
  expect(lines!.match(/<c:dPt>/g)).toHaveLength(2);
  expect(lines!.match(/<c:dLbl>/g)).toHaveLength(4);
  expect(bars).toContain("<c:barChart>");
  expect(bars).toContain("<c:v>Credit</c:v>");
  expect(points).toContain("<c:scatterChart>");
  const data = openOffice(parts["word/embeddings/chart2.xlsx"]!).xml("xl/worksheets/sheet1.xml");
  expect(data).toMatch(/Rates<\/t><\/is><\/c><c r="B2" s="0"><v>5<\/v>/);
  expect(Buffer.from(parts["word/media/picture1.png"]!).subarray(1, 4).toString()).toBe("PNG");

  await versions().selectOption("1");
  await pane().getByText("More", { exact: true }).waitFor({ state: "detached" });
  expect(paragraphsIn((await saveAs("report.docx")).text)[5]).toBe("4");
});
