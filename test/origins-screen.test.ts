import { rmSync } from "node:fs";
import { expect, test } from "vitest";
import { readTable } from "../server/origins.ts";
import { readSpreadsheet, writeSpreadsheet } from "../server/spreadsheets.ts";
import { page } from "./browser.ts";
import { addGivenFolder } from "./folders.ts";
import { host } from "./harness.ts";
import { begin, keep, pane, talk, versions } from "./results.ts";

const FILE = "boxes.xlsx";
const BOXES = "Shelf,Boxes\nWest,4\nEast,7";

const open = (name = FILE) => talk().getByRole("link", { name }).click();
/** The grid takes the clicks on its cells, so don't wait for them to be on top. */
const cell = (text: string) => pane().getByRole("gridcell", { name: text, exact: true });
const type = async (into: string, text: string) => {
  await cell(into).first().click({ force: true });
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
};
const chosen = () => versions().getByRole("option", { selected: true }).textContent();
const button = (name: string) => pane().getByRole("button", { name, exact: true });
const saved = async (project: string) =>
  readSpreadsheet((await host.agent).projects.readBytes(project, `files/${FILE}`).bytes, true);

/** Fills a sheet of the spreadsheet from a file, next to one that calculates with it. */
async function fill(project: string, path: string): Promise<void> {
  const text = `=== Sum ===\nAll,=SUM(Data!B:B)\nPart,=SUM(Data!B2:B3)\nLimit,20\n=== Data: ${path} ===`;
  const { bytes, origins } = await writeSpreadsheet(text, undefined, { origins: [], read: readTable });
  const { projects } = await host.agent;
  projects.keep(project, { kind: "files", name: FILE, content: { bytes }, replace: true, origins, chatId: "other", expert: "stock" });
}

test("the user reads the file of a sheet again, and keeps what they have changed", { tags: ["PROJ-39"] }, async () => {
  const given = addGivenFolder();
  const path = given("boxes.csv", BOXES);
  // The times of the files have a year only in another one.
  await page.clock.setFixedTime(new Date("2026-12-28T09:00:00"));
  const project = await begin(keep(FILE, "1"));
  await fill(project, path);
  await open();
  await cell("11").first().waitFor();
  const from = pane().getByText('The sheet "Data" comes from');
  await expect.poll(() => from.textContent()).toMatch(/comes from .*boxes\.csv as of 12\/01, \d\d:\d\d\./);
  expect(await button("Read again").count()).toBe(0);
  await type("20", "30");
  await expect.poll(chosen).toMatch(/^Version 3 · /);

  // It says so while the file is open, and goes on with what the user has just typed.
  given("boxes.csv", `${BOXES.replace("4", "5")}\nNew,10`);
  await button("Read again").waitFor();
  expect(await from.textContent()).toContain("That file has changed since, at 12/01,");
  await type("30", "40");
  await button("Read again").click();
  await cell("22").waitFor();
  await cell("40").waitFor();
  await expect.poll(chosen).toMatch(/^Version 4 · Read again from its file/);
  await pane().getByText("Check whether they miss it: Sum!B2", { exact: false }).waitFor();
  await button("Read again").waitFor({ state: "detached" });
  expect(await saved(project)).toContain("Limit,40");

  // The next one has another name.
  const next = given("next.csv", "Shelf,Boxes\nWest,1");
  await button("Read another file").click();
  const field = pane().getByRole("textbox", { name: "The whole path" });
  expect(await field.inputValue()).toBe(path);
  await field.fill(`${next}x`);
  await button("Read").click();
  await pane().getByRole("alert").getByText("next.csvx isn't there now").waitFor();
  await field.fill(next);
  await field.press("Enter");
  await cell("1").first().waitFor();
  await expect.poll(() => from.textContent()).toContain("next.csv");
  await field.waitFor({ state: "detached" });
  await expect.poll(chosen).toMatch(/^Version 5 · /);

  // The same again is no new version.
  given("next.csv", "Shelf,Boxes\nWest,1");
  await button("Read again").click();
  await pane().getByText("That file holds the same as before.").waitFor();
  expect(await versions().getByRole("option").count()).toBe(5);

  // An earlier version is only to look at, and what a sheet of another name holds comes from nowhere.
  await versions().selectOption("4");
  await cell("22").waitFor();
  expect(await from.count()).toBe(0);
  await versions().selectOption("5");
  await from.waitFor();
  await pane().getByRole("tab", { name: "Data" }).dblclick();
  await page.keyboard.type("Raw");
  await page.keyboard.press("Enter");
  await from.waitFor({ state: "detached" });
});

test("a copy says when its file has changed or is gone", { tags: ["PROJ-39"] }, async () => {
  const given = addGivenFolder();
  const project = await begin(keep("count.md", "# One"));
  const { projects } = await host.agent;
  const path = given("count.md", "# Four boxes");
  const origins = [{ path, modifiedAt: "2026-12-01T00:00:00.000Z" }];
  projects.keep(project, { kind: "files", name: "count.md", content: { path }, replace: true, origins });
  await open("count.md");
  await pane().getByRole("heading", { name: "Four boxes", level: 1 }).waitFor();
  const from = pane().getByText("This is a copy of");
  await from.waitFor();
  expect(await button("Read another file").count()).toBe(0);
  given("count.md", "# Five boxes");
  await button("Read again").click();
  await pane().getByRole("heading", { name: "Five boxes", level: 1 }).waitFor();
  rmSync(path);
  await pane().getByText("That file isn't there now, or can't be opened.").waitFor();
  expect(await button("Read again").count()).toBe(0);
});
