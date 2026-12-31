import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { readSpreadsheet, writeSpreadsheet } from "../../server/spreadsheets.ts";
import { home, host } from "../../test/harness.ts";
import { context, page } from "./browser.ts";
import { begin, keep, pane, talk, versions } from "./results.ts";

const FILE = "stock.xlsx";
const STOCK = "Shelf,Boxes,Share\nWest,4,0.125\nEast,7,0.5\nAll,=SUM(B2:B3)";

const open = () => talk().getByRole("link", { name: FILE, exact: false }).click();
/** The grid takes the clicks on its cells. With a position, e2e doesn't look for what is on top. */
const cell = (text: string) => pane().getByRole("gridcell", { name: text });
const choose = async (text: string) => {
  await cell(text).first().waitFor();
  const { width, height } = (await cell(text).first().boundingBox())!;
  await cell(text).first().click({ position: { x: width / 2, y: height / 2 } });
};
const type = async (cell: string, text: string, meanwhile?: () => Promise<void>) => {
  await choose(cell);
  await page.keyboard.type(text);
  await meanwhile?.();
  await page.keyboard.press("Enter");
};
const compareButton = () => pane().getByRole("button", { name: "What changed", exact: false });
const chosen = () => versions().getByRole("option", { selected: true }).textContent();

const pathOf = (project: string) => join(home, "projects", project, "files", FILE);
const saved = (project: string) => readSpreadsheet(readFileSync(pathOf(project)), true);
/** Somebody else changes the file as a whole. */
async function saveElsewhere(project: string, text: string): Promise<void> {
  const { projects } = await host.agent;
  const { bytes } = await writeSpreadsheet(text);
  projects.keep(project, { kind: "files", name: FILE, content: { bytes }, replace: true, chatId: "other", expert: "stock" });
}

test("the user works in a spreadsheet, and that is one version", { tags: ["PROJ-35"] }, async () => {
  const project = await begin(keep(FILE, STOCK));
  await open();
  await cell("11").waitFor();
  await type("4", "5");
  await cell("12").waitFor();
  await expect.poll(chosen).toMatch(/^Version 2 · /);
  await type("7", "9");
  await cell("14").waitFor();
  await expect.poll(() => saved(project)).toBe(STOCK.replace("4", "5").replace("7", "9"));
  await page.keyboard.press("ControlOrMeta+z");
  await cell("12").waitFor();
  await expect.poll(() => saved(project)).toBe(STOCK.replace("4", "5"));
  expect(await versions().getByRole("option").count()).toBe(2);

  // An earlier version is only to look at.
  await versions().selectOption({ value: "1" });
  await cell("11").waitFor();
  await choose("4");
  await page.keyboard.type("6");
  await pane().getByText("Nothing was changed: B2 is locked", { exact: false }).waitFor();
  expect(await pane().getByRole("toolbar").count()).toBe(0);
  await pane().getByRole("button", { name: "New sheet", exact: false }).click();
  await expect.poll(() => pane().getByRole("tab").allTextContents()).toEqual(["Sheet1"]);

  // What the user does after coming back belongs to the same version, and what is done last isn't lost.
  await versions().selectOption({ value: "2" });
  await cell("12").waitFor();
  await type("5", "8");
  await pane().getByRole("link", { name: "Back", exact: false }).click();
  await expect.poll(() => saved(project)).toBe(STOCK.replace("4", "8"));
  await pane().getByRole("link", { name: FILE, exact: false }).click();
  await cell("15").waitFor();
  expect(await versions().getByRole("option").count()).toBe(2);
  await type("8", "4");
  await expect.poll(chosen).toMatch(/^Version 3 · /);
});

test("a spreadsheet stays in its place when a change is saved", { tags: ["PROJ-35"] }, async () => {
  await begin(keep(FILE, STOCK));
  const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const top = () => page.evaluate(() => document.querySelector("aside .sheet-frame")!.getBoundingClientRect().top);
  await open();
  await cell("11").waitFor();
  await pane().getByRole("link", { name: "See where it comes from", exact: false }).waitFor();
  const before = await top();
  await context.setViewport({ width: 400, height });
  await expect.poll(() => page.evaluate(() => document.querySelector("aside:has(.sheet-frame)")!.clientWidth)).toBeLessThanOrEqual(400);
  const onPhone = await top();

  // Then there is less and other text above it.
  await type("4", "5");
  await compareButton().waitFor();
  await pane().getByRole("link", { name: "See where it comes from", exact: false }).waitFor({ state: "detached" });
  await expect.poll(top).toBe(onPhone);
  await context.setViewport({ width, height });
  await expect.poll(top).toBe(before);
});

test("nothing overwrites what somebody else has saved meanwhile", { tags: ["PROJ-35"] }, async () => {
  const project = await begin(keep(FILE, STOCK));
  await open();
  await cell("11").waitFor();
  const conflict = pane().getByRole("alert").filter({ hasText: "Somebody else has saved this file meanwhile." });
  // Before the user types, the sheet would show it instead.
  await type("4", "5", () => saveElsewhere(project, "Shelf,Boxes\nNorth,20"));
  await conflict.waitFor();
  // The user can go on until then.
  await type("7", "9");
  await cell("14").waitFor();
  expect(await saved(project)).toBe("Shelf,Boxes\nNorth,20");
  await conflict.getByRole("button", { name: "Save mine", exact: false }).click();
  await conflict.waitFor({ state: "detached" });
  expect(await saved(project)).toBe(STOCK.replace("4", "5").replace("7", "9"));
  await expect.poll(() => versions().getByRole("option").count()).toBe(3);

  await type("9", "1", () => saveElsewhere(project, "Shelf,Boxes\nSouth,30"));
  await conflict.getByRole("button", { name: "Drop my last changes", exact: false }).click();
  await cell("30").waitFor();
  expect(await conflict.count()).toBe(0);
  await type("30", "31");
  await expect.poll(() => saved(project)).toBe("Shelf,Boxes\nSouth,31");
  await expect.poll(chosen).toMatch(/^Version 5 · /);

  // What others save appears by itself if nothing is lost by that, not while the user is typing.
  await choose("31");
  await page.keyboard.type("32");
  await saveElsewhere(project, "Shelf,Boxes\nSouth,40");
  await expect.poll(chosen, { timeout: 20_000 }).toMatch(/^Version 6 · /);
  expect(await cell("40").count()).toBe(0);
  await page.keyboard.press("Escape");
  await cell("40").waitFor();
});

