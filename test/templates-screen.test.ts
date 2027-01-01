import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator } from "playwright-core";
import { expect, test } from "vitest";
import { page } from "./browser.ts";
import { changeSetting, home } from "./harness.ts";
import { openOffice, paragraphsIn, shapesIn } from "./office.ts";
import { begin, keep, pane, talk } from "./results.ts";
import { deckTemplate, FOOTER, reportTemplate } from "./templates.ts";

const DECK = `# The harbour is ready
For the board

## All of the cranes have been checked twice and nobody has found anything that would have to wait
- North
  - Crane 4
- South

> Thank the crew.

## Who does what
| What | Days |
|---|---|
| Paint | 3 |

## ${"Left "}
### North
${"- A line of the list\n".repeat(9)}
### South
Nothing
`;
const REPORT = "# Harbour\n\nReady.\n\n## Cranes\n\n1. North\n2. South\n\n- Paint\n\n![Days](days.csv?bars)\n";

function write(name: string, content: Buffer): string {
  const path = join(home, name);
  writeFileSync(path, content);
  return path;
}

async function saveAs(name: string) {
  await pane().getByRole("button", { name: "Hand over" }).click();
  const saved = page.waitForEvent("download");
  await pane().getByRole("button", { name: `Save ${name}` }).click();
  const file = openOffice(readFileSync(await (await saved).path()));
  await page.keyboard.press("Escape");
  return { ...file, paths: Object.keys(file.parts) };
}

test("slides are made from the user's template", { tags: ["PROJ-72"] }, async () => {
  await begin(keep("deck.slides", DECK));
  await talk().getByRole("link", { name: /deck\.slides/ }).click();
  await changeSetting(["templates", "powerpoint"], write("company.potx", deckTemplate()));
  const { xml, paths } = await saveAs("deck.pptx");

  // It is a presentation and no template any more, and nothing of what came with the template is left.
  expect(xml("[Content_Types].xml")).toContain('PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"');
  expect(xml("ppt/presentation.xml").match(/<p:sldId /g)).toHaveLength(4);
  expect(xml("ppt/presentation.xml")).not.toContain("modifyVerifier");
  expect(paths.filter((path) => /old|docProps|viewProps|\/$/.test(path))).toEqual([]);
  expect(xml("ppt/theme/theme1.xml")).toContain("Harbour");
  // PowerPoint refuses notes that share their theme with the slides.
  expect(xml("ppt/notesMasters/_rels/notesMaster1.xml.rels")).toContain("theme2.xml");
  expect(xml("ppt/slideMasters/_rels/slideMaster1.xml.rels")).toContain("theme1.xml");
  expect(shapesIn(xml("ppt/notesSlides/notesSlide2.xml")).at(-1)!.says).toEqual(["Thank the crew."]);

  const slides = [1, 2, 3, 4].map((number) => shapesIn(xml(`ppt/slides/slide${number}.xml`)));
  const layouts = [1, 2, 3, 4].map((number) => /slideLayouts\/(\w+)/.exec(xml(`ppt/slides/_rels/slide${number}.xml.rels`))![1]);
  expect(layouts).toEqual(["Cover", "Text", "Title", "Text"]);
  expect(slides[0]!.map(({ name, place, says }) => [name, place, says.join()])).toEqual([
    ["Title", 'type="ctrTitle"', "The harbour is ready"],
    ["Subtitle", 'type="subTitle" idx="1"', "For the board"],
    ["Footer", 'type="ftr" idx="11"', FOOTER],
  ]);
  expect(slides[1]!.map(({ name, place }) => [name, place])).toEqual([
    ["Title", 'type="title"'],
    ["Text", 'idx="1"'],
    ["Footer", 'type="ftr" idx="11"'],
    ["Slide number", 'type="sldNum" idx="12"'],
  ]);
  // The first level has no bullet in this template, so that North and South bring their own. The second one has.
  expect(xml("ppt/slides/slide2.xml").match(/<a:buChar /g)).toHaveLength(2);
  // Everything stands where the template has its text, also on the slide that would be too much for it.
  for (const { box, name } of slides.slice(1).flat()) {
    if (!box) continue;
    const [x, y, width, height] = box as [number, number, number, number];
    expect([name, x >= 29, y >= 89, x + width <= 361, y + height <= 391]).toEqual([name, true, true, true, true]);
  }
  // The title that needs two lines makes those of the other slides smaller, too.
  const sizes = [2, 3, 4].map((number) => /<a:rPr[^>]*sz="(\d+)"/.exec(xml(`ppt/slides/slide${number}.xml`))![1]);
  expect(new Set(sizes).size).toBe(1);
  expect(Number(sizes[0])).toBeLessThan(2800);
});

test("the layouts of PowerPoint count, whatever is in them", { tags: ["PROJ-72"] }, async () => {
  await begin(keep("deck.slides", DECK));
  await talk().getByRole("link", { name: /deck\.slides/ }).click();
  await changeSetting(["templates", "powerpoint"], write("company.pptx", deckTemplate({ isTyped: true })));
  const { xml } = await saveAs("deck.pptx");
  const layouts = [1, 2, 3, 4].map((number) => /slideLayouts\/(\w+)/.exec(xml(`ppt/slides/_rels/slide${number}.xml.rels`))![1]);
  expect(layouts).toEqual(["Cover", "Text", "Title", "Text"]);
  // It had no notes, so that they look like those of the app.
  expect(shapesIn(xml("ppt/notesSlides/notesSlide2.xml")).at(-1)!.says).toEqual(["Thank the crew."]);
  expect(xml("ppt/presentation.xml")).toMatch(/<\/p:sldMasterIdLst><p:notesMasterIdLst>.*<\/p:notesMasterIdLst><p:sldIdLst>/);
});

test("a report is made from the user's template", { tags: ["PROJ-72"] }, async () => {
  await begin(keep("days.csv", "Crane,Days\nNorth,3\nSouth,5\n"), keep("report.md", REPORT));
  await talk().getByRole("link", { name: /report\.md/ }).click();
  await changeSetting(["templates", "word"], write("company.dotx", reportTemplate()));
  const { xml, paths } = await saveAs("report.docx");

  expect(xml("[Content_Types].xml")).toContain('PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"');
  expect(paths.filter((path) => /old|docProps|comments|\/$/.test(path))).toEqual([]);
  const text = xml("word/document.xml");
  // The styles have the ids of the template. What its file has no style for gets one of the app.
  expect(paragraphsIn(text).slice(0, 6)).toEqual(["a3: Harbour", "Ready.", "1: Cranes", "North", "South", "Paint"]);
  expect(paragraphsIn(text)[6]).toBe("OwnCaption: Days");
  const styles = xml("word/styles.xml");
  expect(styles).toMatch(/w:styleId="OwnCaption"><w:name w:val="caption"\/><w:basedOn w:val="a"\/>/);
  expect(styles.match(/w:val="(Title|heading 1)[",]/g)).toHaveLength(2);
  expect(xml("word/header1.xml")).toContain(FOOTER);
  expect(text).toMatch(/<w:sectPr><w:headerReference [^>]*r:id="rId4"\/><w:pgSz w:w="10000"/);
  // The chart is as wide as the text of this paper: 6000 twentieths of a point.
  expect(text).toContain(`<wp:extent cx="${300 * 12_700}"`);
  expect(xml("word/settings.xml")).not.toContain("writeProtection");
  expect(xml("word/numbering1.xml").match(/<w:num /g)).toHaveLength(2);

  await changeSetting(["templates", "word"], write("lists.docx", reportTemplate({ hasLists: true })));
  const { xml: next } = await saveAs("report.docx");
  // Those of the template keep their numbers, and how the lists look stands before them.
  const lists = [...next("word/numbering.xml").matchAll(/<w:(abstractNum|num|numIdMacAtCleanup) w:\w+="(\d+)"/g)].map(([, name, id]) => `${name} ${id}`);
  expect(lists).toEqual(["abstractNum 7", "abstractNum 8", "abstractNum 9", "num 3", "num 4", "num 5", "numIdMacAtCleanup 1"]);
  expect([...next("word/document.xml").matchAll(/<w:numId w:val="(\d)"/g)].map(([, id]) => id)).toEqual(["5", "5", "4"]);
});

test("without the template there is no file, and the settings say so before", { tags: ["PROJ-72"] }, async () => {
  const project = await begin(keep("report.md", REPORT));
  const [word, powerpoint] = ["Word", "PowerPoint"].map((name) => page.getByRole("region", { name: `Template for ${name}`, exact: true }));
  const type = async (setting: Locator, path: string) => {
    await setting.getByRole("textbox").fill(path);
    await setting.getByRole("textbox").press("Enter");
  };
  await page.evaluate(() => (location.hash = "#settings/templates.word"));
  const path = write("company.docx", reportTemplate());
  await type(word!, path);
  await word!.getByText("This template can be used.").waitFor();
  await type(powerpoint!, write("plain.pptx", deckTemplate({ only: ["Title", "Picture"] })));
  await powerpoint!.getByText("The template for PowerPoint can't be used").waitFor();
  await type(word!, "~/company.pdf");
  await word!.getByText("It has to be a .docx or .dotx file").waitFor();

  let saved = 0;
  page.on("download", () => saved++);
  await page.evaluate((id) => (location.hash = `#project/${id}/files/files%2Freport.md`), project);
  await pane().getByRole("button", { name: "Hand over" }).click();
  const save = pane().getByRole("button", { name: "Save report.docx" });
  rmSync(path);
  await save.click();
  await pane().getByText(`The template ${path} can't be read`).waitFor();
  writeFileSync(path, "No file of Word");
  await save.click();
  await pane().getByText("The template for Word can't be used").waitFor();
  expect(saved).toBe(0);
});
