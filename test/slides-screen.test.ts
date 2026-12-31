import { readFileSync } from "node:fs";
import type { Locator } from "playwright-core";
import { expect, test } from "vitest";
import { message, page, paste } from "./browser.ts";
import { azure } from "./harness.ts";
import { openOffice, pagesIn, shapesIn } from "./office.ts";
import { begin, keep, pane, talk, versions } from "./results.ts";

const CAUSES = "Cause,Share\nTime of the volatility,84\nMarket data,7\nApproximation,9\n";
const DESKS = "Desk,Correlation\nYen options,0.77\nFX options,0.91\n";
const FLOW = `# The run
stage Input
  market Market data
stage Compute
  risk Risk run | sensitivities
market -> risk
`;
const DECK = `# The desk is green again
For risk management

> One decision today.

## One cause makes up most of it
- The volatility is taken at **two times**
- See [the page](https://example.com/)
  1. First
  2. Second
- [x] Checked

![Share of each cause](causes.csv?x=Cause&y=Share&bars)

> The shares add up to 100%.

## All desks but one are green
### Desks
![](desks.csv)
### The run
![](flow.diagram)

## Who does what
| What | Days |
|---|---|
| Change the batch | 3 |
`;

/** What reaches out of its place on a slide. Nothing was measured, so this shows whether the guess holds with the real fonts. */
const cutIn = (shown: Locator) =>
  shown.locator(".slide-sheet > *").evaluateAll((places) =>
    places.flatMap((place) => {
      const { top, bottom, right } = place.getBoundingClientRect();
      const contents = [...(place.querySelector(".passage") ?? place).children].filter((child) => !child.matches(".passage-tools"));
      const isCut = (box: DOMRect) => box.top < top - 1 || box.bottom > bottom + 1 || box.right > right + 1;
      return contents.filter((child) => isCut(child.getBoundingClientRect())).map(({ textContent }) => textContent);
    }),
  );
const slide = (number: number) => pane().getByRole("region", { name: `Slide ${number}`, exact: true });
const open = () => talk().getByRole("link", { name: /^The desk is green again/ }).click();
const begun = (...more: string[]) =>
  begin(keep("causes.csv", CAUSES), keep("desks.csv", DESKS), keep("flow.diagram", FLOW), ...[DECK, ...more].map((text) => keep("deck.slides", text)));

test("slides stand beside the conversation, and all of it fits on them", { tags: ["PROJ-68"] }, async () => {
  await begun();
  await open();
  await pane().getByText("4 slides").waitFor();
  await slide(1).getByRole("heading", { name: "The desk is green again" }).waitFor();
  await slide(1).getByText("One decision today.").waitFor();
  await slide(2).getByText("two times").waitFor();
  await slide(2).locator(".ex-chart-svg").waitFor();
  expect(await slide(2).getByRole("link", { name: "the page" }).getAttribute("href")).toBe("https://example.com/");
  await slide(2).getByRole("link", { name: "causes.csv" }).waitFor();
  await slide(3).getByRole("cell", { name: "0.77" }).waitFor();
  await slide(3).getByRole("group", { name: "The run" }).getByText("Risk run").waitFor();
  await slide(4).getByRole("cell", { name: "Change the batch" }).waitFor();
  expect(await pane().locator(".notice").count()).toBe(0);
  expect(await cutIn(pane())).toEqual([]);
});

test("the user rewrites a part of a slide, or adds it to a message", { tags: ["PROJ-68", "PROJ-40", "PROJ-41"] }, async () => {
  await begun();
  await open();
  await slide(4).getByRole("heading", { name: "Who does what" }).hover();
  await slide(4).getByRole("button", { name: "Rewrite" }).first().click();
  const field = slide(4).getByRole("textbox");
  expect(await field.inputValue()).toBe("## Who does what");
  await field.fill("## Rates changes the batch");
  await slide(4).getByRole("button", { name: "Save" }).click();
  await slide(4).getByRole("heading", { name: "Rates changes the batch" }).waitFor();
  await expect.poll(() => versions().locator("option").count()).toBe(2);

  await slide(1).getByText("One decision today.").hover();
  await slide(1).locator(".slide-notes").getByRole("button", { name: "Rewrite" }).click();
  expect(await slide(1).getByRole("textbox").inputValue()).toBe("> One decision today.");
  await slide(1).getByRole("button", { name: "Cancel" }).click();

  await slide(2).getByText("two times").hover();
  await slide(2).locator(".slide-text").getByRole("button", { name: "Add to message" }).click();
  await message().fill("Say it in one line");
  await message().press("Enter");
  await expect.poll(() => JSON.stringify(azure.requests.at(-1)?.body)).toContain("- The volatility is taken at **two times**");
});

test("the user presents the slides", { tags: ["PROJ-69"] }, async () => {
  await begun();
  await open();
  await pane().getByRole("button", { name: "Present" }).click();
  const shown = page.getByRole("dialog", { name: "Presentation" });
  const title = (name: string) => shown.getByRole("heading", { name }).waitFor();
  const isWhole = () => page.evaluate(() => document.fullscreenElement !== null);
  await title("The desk is green again");
  await expect.poll(isWhole).toBe(true);
  await page.keyboard.press("ArrowRight");
  await title("One cause makes up most of it");
  expect(await cutIn(shown)).toEqual([]);
  await shown.getByRole("heading").click();
  await title("All desks but one are green");
  expect(await cutIn(shown)).toEqual([]);
  await page.keyboard.press("End");
  await page.keyboard.press("PageDown");
  await title("Who does what");
  expect(await cutIn(shown)).toEqual([]);
  await shown.getByText("4 of 4").waitFor();
  await shown.getByRole("button", { name: "Notes" }).click();
  await shown.getByText("There are no notes for this slide.").waitFor();
  await shown.getByRole("button", { name: "Back" }).click();
  // The button has the keys now, but the arrows go on as before.
  await page.keyboard.press("ArrowLeft");
  await shown.getByText("The shares add up to 100%.").waitFor();
  await shown.getByRole("button", { name: "End" }).click();
  await shown.waitFor({ state: "detached" });
  await expect.poll(isWhole).toBe(false);
});

test("slides become a PowerPoint file with the numbers of their files", { tags: ["PROJ-70", "PROJ-43"] }, async () => {
  await begun(`${DECK}\n![Lost](lost.csv)\n`);
  await open();
  await pane().getByRole("button", { name: "Hand over" }).click();
  const saved = page.waitForEvent("download");
  await pane().getByRole("button", { name: "Save deck.pptx" }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toBe("deck.pptx");
  const { xml } = openOffice(readFileSync(await download.path()));
  const slides = [1, 2, 3, 4].map((number) => shapesIn(xml(`ppt/slides/slide${number}.xml`)));
  expect(slides[0]!.map(({ says }) => says)).toEqual([["The desk is green again"], ["For risk management"]]);
  expect(slides[1]!.map(({ name }) => name)).toEqual(["Title", "Text", "Text", "Share of each cause", "Slide number"]);
  expect(xml("ppt/charts/chart1.xml")).toContain("<c:v>84</c:v>");
  expect(slides[2]!.map(({ says }) => says.join())).toEqual(
    expect.arrayContaining(["Desk,Correlation,Yen options,0.77,FX options,0.91", "Risk run,sensitivities"]),
  );
  expect(slides[3]!.map(({ says }) => says.join())).toContain(`Could not show "Lost": files/lost.csv doesn't exist any more.`);
  const [first, second] = shapesIn(xml("ppt/notesSlides/notesSlide2.xml")).at(-1)!.says;
  expect(first).toBe("The shares add up to 100%.");
  expect(second).toMatch(/^causes\.csv, \w{3} \d+, \d{4}, \d+:\d\d [AP]M$/);
});

test("only the slides are on the paper, each on a page of its own", { tags: ["PROJ-71"] }, async () => {
  await begun();
  await open();
  await pane().getByRole("button", { name: "Hand over" }).click();
  // The window for printing is one of the browser, and nobody could close it here.
  await page.evaluate(() => {
    window.print = () => document.body.setAttribute("data-prints", document.title);
  });
  const title = await page.title();
  await pane().getByRole("button", { name: "Print, or save as PDF" }).click();
  await page.locator('body[data-prints="deck"]').waitFor();
  await page.emulateMedia({ media: "print" });
  await page.locator(".pages .ex-chart-svg").waitFor();
  expect(await cutIn(page.locator(".pages"))).toEqual([]);
  expect(await pane().isVisible()).toBe(false);
  await page.emulateMedia({ media: null });
  // Making a PDF ends as printing does.
  expect(pagesIn(await page.pdf({ preferCSSPageSize: true }))).toEqual(Array.from({ length: 4 }, () => "0 0 960 540"));
  await page.locator(".pages").waitFor({ state: "detached" });
  expect(await page.title()).toBe(title);
});

test("what is on no slide or doesn't fit is said to the user and to the model", { tags: ["PROJ-68"] }, async () => {
  const long = `## Too much\n${"- A line of the list\n".repeat(20)}`;
  await begun(`Before\n\n${long}\n![Lost](lost.csv)\n\n![Photo](photo.png)\n\n\`\`\`\ncode\n\`\`\`\n\n## More\n![](desks.csv)\n`, "Nothing");
  const heard = JSON.stringify(azure.requests.at(-1)!.body);
  for (const note of [
    "What begins in line 1 is on no slide: it stands before the first heading",
    "Slide 1 holds more than fits on it. Shorten it or make two of it",
    "lost.csv can't be shown",
    "photo.png is no CSV or Excel file and no diagram of the project",
    "There is no slide in it",
  ]) expect(heard).toContain(note);
  await talk().getByRole("link", { name: /deck\.slides/ }).click();
  await pane().getByText("There is no slide in this file.", { exact: false }).waitFor();
  await versions().selectOption("2");
  await pane().getByText("What begins in line 1 is on no slide: it stands before the first heading.").waitFor();
  await slide(1).getByText("This slide holds more than fits on it.", { exact: false }).waitFor();
  await slide(1).getByText('Could not show "Lost"', { exact: false }).waitFor();
  await slide(1).getByText('Could not show "Photo": This is no CSV or Excel file and no diagram of the project.').waitFor();
});

test("a copy of slides has their texts, tables and pictures", { tags: ["PROJ-68", "PROJ-29"] }, async () => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await begun();
  await open();
  await slide(2).locator(".ex-chart-svg").waitFor();
  await pane().getByRole("button", { name: "Copy as shown" }).click();
  await pane().getByRole("button", { name: "Copied" }).waitFor();
  const { html, text } = await paste();
  expect(text).toBe(DECK);
  expect(html).toMatch(/<h3[^>]*>One cause makes up most of it<\/h3>/);
  expect(html).toMatch(/<td [^>]*text-align:right[^>]*>0\.77<\/td>/);
  expect(html).not.toMatch(/Present|Rewrite|4 slides/);
  // In the size of the slide, however small that is on the screen
  const widths = [...html.matchAll(/<img [^>]*width="(\d+)"/g)].map(([, width]) => Number(width));
  expect(widths).toHaveLength(2);
  expect(widths[0]).toBeGreaterThan(500);
});
