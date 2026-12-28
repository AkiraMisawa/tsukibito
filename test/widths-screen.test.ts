import type { Locator } from "playwright-core";
import { expect, test } from "vitest";
import { message, open, page, person } from "./browser.ts";
import { addExpert, write } from "./folders.ts";
import { post } from "./harness.ts";

const list = () => page.getByRole("navigation", { name: "tsukibito and the experts" });
const pane = () => page.getByRole("complementary");
const listEdge = () => page.getByRole("separator", { name: "Width of the list" });
const paneEdge = () => page.getByRole("separator", { name: "Width of the side pane" });

/** Checks a width in pixels. With letters of 14 px, 1rem is 14 of them. */
const expectWidth = (part: Locator, width: number) =>
  expect.poll(async () => Math.round((await part.boundingBox())!.width)).toBe(width);

/** Takes an edge with the mouse. The result moves it so far to the right from there, or below 0 to the left. */
async function take(edge: Locator): Promise<(by: number) => Promise<void>> {
  const { x, y, width, height } = (await edge.boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  return (by) => page.mouse.move(x + width / 2 + by, y + height / 3);
}

async function drag(edge: Locator, by: number): Promise<void> {
  const move = await take(edge);
  await move(by);
  await page.mouse.up();
}

const goTo = (address: string) => page.evaluate((address) => void (location.hash = address), address);

test("the user changes the width of the list on the left", { tags: ["SCREEN-21"] }, async () => {
  await open();
  await message().fill("Three ");
  await expectWidth(list(), 245);
  await drag(listEdge(), 60);
  await expectWidth(list(), 305);
  // Whoever is writing goes on.
  await page.keyboard.type("boxes");
  expect(await message().inputValue()).toBe("Three boxes");
  await page.reload();
  await expectWidth(list(), 305);

  // It stops at a limit until the mouse is back there.
  const move = await take(listEdge());
  await move(700);
  await expectWidth(list(), 448);
  await move(100);
  await expectWidth(list(), 405);
  await page.mouse.up();
  await move(0);
  await expectWidth(list(), 405);

  await listEdge().press("End");
  await listEdge().press("ArrowLeft");
  await expectWidth(list(), 434);
  await expect.poll(() => listEdge().getAttribute("aria-valuenow")).toBe("34");
  await listEdge().press("Home");
  await listEdge().press("ArrowRight");
  await expectWidth(list(), 210);
  // Other keys and buttons do nothing.
  await listEdge().press("ArrowUp");
  await listEdge().hover();
  await page.mouse.down({ button: "right" });
  await page.mouse.move(300, 200);
  await page.mouse.up({ button: "right" });
  await expectWidth(list(), 210);

  // On a narrow screen the list lies over the page as before.
  await page.setViewportSize({ width: 700, height: 700 });
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expectWidth(list(), 245);
  expect(await listEdge().isVisible()).toBe(false);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expectWidth(list(), 210);

  await listEdge().dblclick();
  await expectWidth(list(), 245);
  await page.reload();
  await expectWidth(list(), 245);
});

test("the user changes the width of the pane on the right", { tags: ["SCREEN-21"] }, async () => {
  addExpert("stock", "Stock");
  const { id } = await (await post("/api/projects", { name: "Move the stock" })).json();
  const day = { due: null, dueTime: null, start: null, day: null };
  const draft = { title: "Count the boxes", asker: "", minutes: 60, source: "", project: null, ...day };
  const task = await (await post("/api/tasks", draft)).json();
  write(`projects/${id}/files/note.txt`, "Only text");
  await open();
  await person("Move the stock").click();
  await expectWidth(pane(), 393);
  await drag(paneEdge(), -100);
  await expectWidth(pane(), 493);

  // An open file has a width of its own, and the conversation keeps some room.
  await pane().getByRole("link", { name: "note.txt" }).click();
  await expectWidth(pane(), 518);
  await drag(paneEdge(), -900);
  await expectWidth(pane(), 727);
  await expectWidth(page.locator(".half").first(), 308);
  await page.setViewportSize({ width: 1600, height: 720 });
  await expectWidth(page.locator(".half").first(), 628);
  await page.setViewportSize({ width: 1280, height: 720 });
  await paneEdge().press("ArrowRight");
  await expectWidth(pane(), 713);
  await pane().getByRole("button", { name: "Use the whole width" }).click();
  await expectWidth(pane(), 1035);
  expect(await paneEdge().isVisible()).toBe(false);
  await page.reload();
  await expectWidth(pane(), 713);
  await pane().getByRole("link", { name: "Back" }).click();
  await expectWidth(pane(), 493);

  // Other pages have the same widths.
  await goTo("expert/stock/knowledge/knowledge%2Ffacts.md");
  await pane().getByText("Body of the facts").waitFor();
  await expectWidth(pane(), 713);
  for (const view of ["list", "calendar"]) {
    await goTo(`tasks/${view}/${task.id}`);
    await page.getByRole("complementary", { name: "Task" }).waitFor();
    await expectWidth(pane(), 493);
  }

  // In a smaller window, the pane lies over the page.
  await page.setViewportSize({ width: 1000, height: 700 });
  await drag(paneEdge(), 100);
  await expectWidth(pane(), 393);
  await page.setViewportSize({ width: 700, height: 700 });
  await expectWidth(pane(), 440);
  expect(await paneEdge().isVisible()).toBe(false);
});
