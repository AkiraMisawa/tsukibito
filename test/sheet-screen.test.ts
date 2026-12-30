import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { readSpreadsheet, writeSpreadsheet } from "../server/spreadsheets.ts";
import { page, paste, person } from "./browser.ts";
import { write } from "./folders.ts";
import { home, host } from "./harness.ts";
import { begin, keep, pane, talk, versions } from "./results.ts";
import { xlsx } from "./xlsx.ts";

const FILE = "stock.xlsx";
const STOCK = "Shelf,Boxes,Share\nWest,4,0.125\nEast,7,0.5\nAll,=SUM(B2:B3)";

const open = () => talk().getByRole("link", { name: FILE }).click();
/** The grid takes the clicks on its cells, so don't wait for them to be on top. */
const cell = (text: string) => pane().getByRole("gridcell", { name: text, exact: true });
const choose = (text: string) => cell(text).first().click({ force: true });
const type = async (cell: string, text: string, meanwhile?: () => Promise<void>) => {
  await choose(cell);
  await page.keyboard.type(text);
  await meanwhile?.();
  await page.keyboard.press("Enter");
};
const compareButton = () => pane().getByRole("button", { name: "What changed" });
const compare = () => compareButton().click();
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
  await versions().selectOption("1");
  await cell("11").waitFor();
  await choose("4");
  await page.keyboard.type("6");
  await pane().getByText("Nothing was changed: B2 is locked").waitFor();
  expect(await pane().getByRole("toolbar").count()).toBe(0);
  await pane().getByRole("button", { name: "New sheet" }).click();
  await expect.poll(() => pane().getByRole("tab").allTextContents()).toEqual(["Sheet1"]);

  // What the user does after coming back belongs to the same version, and what is done last isn't lost.
  await versions().selectOption("2");
  await cell("12").waitFor();
  await type("5", "8");
  await pane().getByRole("link", { name: "Back" }).click();
  await expect.poll(() => saved(project)).toBe(STOCK.replace("4", "8"));
  await pane().getByRole("link", { name: FILE }).click();
  await cell("15").waitFor();
  expect(await versions().getByRole("option").count()).toBe(2);
  await type("8", "4");
  await expect.poll(chosen).toMatch(/^Version 3 · /);
});

test("a spreadsheet stays in its place when a change is saved", { tags: ["PROJ-35"] }, async () => {
  await begin(keep(FILE, STOCK));
  const { width, height } = page.viewportSize()!;
  const top = () => pane().locator(".sheet-frame").evaluate((frame) => frame.getBoundingClientRect().top);
  await open();
  await cell("11").waitFor();
  await pane().getByRole("link", { name: "See where it comes from" }).waitFor();
  const before = await top();
  await page.setViewportSize({ width: 400, height });
  await expect.poll(() => pane().evaluate((element) => element.clientWidth)).toBeLessThanOrEqual(400);
  const onPhone = await top();

  // Then there is less and other text above it.
  await type("4", "5");
  await compareButton().waitFor();
  await pane().getByRole("link", { name: "See where it comes from" }).waitFor({ state: "detached" });
  await expect.poll(top).toBe(onPhone);
  await page.setViewportSize({ width, height });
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
  await conflict.getByRole("button", { name: "Save mine" }).click();
  await conflict.waitFor({ state: "detached" });
  expect(await saved(project)).toBe(STOCK.replace("4", "5").replace("7", "9"));
  await expect.poll(() => versions().getByRole("option").count()).toBe(3);

  await type("9", "1", () => saveElsewhere(project, "Shelf,Boxes\nSouth,30"));
  await conflict.getByRole("button", { name: "Drop my last changes" }).click();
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

test("changes that can't be saved stay on the screen", { tags: ["PROJ-35"] }, async () => {
  const project = await begin(keep(FILE, STOCK));
  await open();
  await cell("11").waitFor();
  await page.route("**/spreadsheet?*", (route) => route.abort());
  await type("4", "5");
  await pane().getByRole("alert").getByText("can't be reached").waitFor();
  await page.unroute("**/spreadsheet?*");
  await pane().getByRole("button", { name: "Save again" }).click();
  await pane().getByRole("alert").waitFor({ state: "detached" });
  expect(await saved(project)).toBe(STOCK.replace("4", "5"));
});

test("a file from elsewhere says what can't be shown", { tags: ["PROJ-35"] }, async () => {
  const project = await begin(keep(FILE, STOCK));
  const cells =
    '<row r="1"><c r="A1"><v>4</v></c><c r="B1"><f>A1*2</f><v>8</v></c><c r="C1"><f>[1]Shelf!A1</f><v>3</v></c></row>';
  const link = '<hyperlinks><hyperlink ref="A1" location="Sheet1!B1"/></hyperlinks>';
  const folder = `projects/${project}/files`;
  write(`${folder}/links.xlsx`, xlsx(cells, link));
  write(`${folder}/none.xlsx`, "Not a spreadsheet");
  // The app only reads folders that the user has put there.
  write(`${folder}/given/links.xlsx`, xlsx(cells, link));
  const look = async (name: string) => {
    await pane().getByRole("link", { name: "Files" }).or(pane().getByRole("link", { name: "Back" })).click();
    await pane().getByRole("link", { name: new RegExp(`^${name}`) }).click();
  };
  await look("none.xlsx");
  await pane().getByText("This file can't be shown here.").waitFor();
  await look("links.xlsx");
  await cell("8").waitFor();
  const lost = "the calculation of some formulas, whose cells keep their last result, links to other places.";
  await pane().getByText(`This can't be shown here: ${lost} If you change something`).waitFor();
  await type("4", "5");
  await cell("10").waitFor();
  await expect.poll(chosen).toMatch(/^Version 2 · /);
  await look("given/links.xlsx");
  await pane().getByText(`This can't be shown here: ${lost}`, { exact: true }).waitFor();
  await cell("8").waitFor();
  expect(await pane().getByRole("toolbar").count()).toBe(0);
});

test("two versions of a spreadsheet are compared by their cells", { tags: ["PROJ-37"] }, async () => {
  const project = await begin(keep(FILE, STOCK), keep(FILE, STOCK.replace("East,7,0.5", "East,8,0.5\nNorth,1,0")));
  await saveElsewhere(project, "=== Sheet1 ===\nShelf,Boxes,Share\nWest,4,0.125\n=== More ===\nOn,1");
  await open();
  await cell("West").waitFor();
  await compare();
  const cells = () => pane().getByRole("gridcell").allTextContents();
  await cell("More").first().waitFor();
  const rows = ["Row 3 | East, 8, 0.5", "Row 4 | North, 1, 0", "Row 5 | All, =SUM(B2:B3)"];
  expect(await cells()).toEqual([
    ...rows.flatMap((row) => ["Sheet1", ...row.split(" | "), "(nothing)"]),
    ...["More", "Whole sheet", "(nothing)", "More"],
  ]);
  await versions().selectOption("2");
  await expect.poll(cells).toEqual(["Row 4", "(nothing)", "North, 1, 0", "B3", "7", "8"]);

  // To look at another sheet is no change.
  let count = 0;
  page.on("request", (request) => void (count += Number(request.method() === "PUT")));
  await versions().selectOption("3");
  await compare();
  await cell("West").waitFor();
  for (const [sheet, text] of [["More", "On"], ["Sheet1", "West"], ["More", "On"]] as const) {
    await pane().getByRole("tab", { name: sheet }).click();
    await cell(text).waitFor();
  }
  // The file can be saved before the test hears of the request.
  const sent = page.waitForRequest((request) => request.method() === "PUT");
  await type("1", "2");
  await expect.poll(() => saved(project)).toMatch(/On,2$/);
  await sent;
  expect(count).toBe(1);
});

test("the user adds cells of a spreadsheet to a message", { tags: ["PROJ-41"] }, async () => {
  await begin(keep(FILE, "Shelf,Boxes,Share\nWest,4,12.50%\nNorth,5,10.00%\nEast,7,50.00%"));
  await open();
  await cell("12.50%").waitFor();
  // The grid doesn't count a row that is hidden, but it is a part of what is selected.
  await choose("North");
  await page.keyboard.press("Control+9");
  await expect.poll(() => cell("North").count()).toBe(0);
  await choose("West");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await page.getByRole("button", { name: `${FILE}: Sheet1!A2:C4` }).click();
  const rows = ["West · 4 · 12.50%", "North · 5 · 10.00%", "East · 7 · 50.00%"];
  const part = page.locator(".composer li", { hasText: FILE });
  expect((await part.getAttribute("title"))!.split("\n")).toEqual(["Sheet1!A2:C4", ...rows]);

  // A cell can change while it stays selected.
  await choose("50.00%");
  const offered = page.getByRole("button", { name: `${FILE}: Sheet1!C4` });
  await offered.waitFor();
  await page.keyboard.press("Delete");
  await expect.poll(() => cell("50.00%").count()).toBe(0);
  await offered.click();
  expect(await part.last().getAttribute("title")).toBe("Sheet1!C4");
});

test("a spreadsheet is copied as it is shown", { tags: ["PROJ-29"] }, async () => {
  await begin(keep(FILE, "Shelf,Boxes,Share,Counted\nWest,1234.5,12.50%,2026-12-25\nEast,7,50%,"));
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await open();
  await cell("12.50%").waitFor();
  await choose("East");
  await page.keyboard.press("ControlOrMeta+b");
  await pane().getByRole("button", { name: "Bold", pressed: true }).waitFor();
  // Elsewhere, the same key closes the list on the left.
  expect(await person("Move the stock").isVisible()).toBe(true);
  await pane().getByRole("button", { name: "Copy as shown" }).click();
  await pane().getByRole("button", { name: "Copied" }).waitFor();
  const { html, text } = await paste();
  expect(text).toBe("Shelf\tBoxes\tShare\tCounted\nWest\t1234.5\t12.50%\t12/25/2026\nEast\t7\t50%\t\n");
  const looks = new Map([...html.matchAll(/<td([^>]*)>([^<]*)/g)].map(([, look, shown]) => [shown, look]));
  // A bold header, and what the user has made bold
  for (const shown of ["Boxes", "East"]) expect(looks.get(shown)).toContain("font-weight:bold");
  expect(looks.get("West")).not.toContain("bold");
  expect(looks.get("12.50%")).toContain('x:num="0.125"');
  expect(looks.get("12.50%")).toContain("text-align:right");
  expect(looks.get("12/25/2026")).toMatch(/x:num="46381".*mso-number-format:"m\\\/d\\\/yyyy"/);
});
