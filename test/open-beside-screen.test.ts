import { beforeEach, expect, test } from "vitest";
import { projectLink } from "../shared/places.ts";
import { clickPart, message, open, page, readyToSend, talkTo } from "./browser.ts";
import { addExpert, write } from "./folders.ts";
import { azure, createChat, FIRST, post, restartWith } from "./harness.ts";

// What stands beside the conversation goes along with a message, so that the user can call it "this".

const main = () => page.getByRole("main");
const field = () => page.locator(".composer");
/** What goes along with the next message */
const pointed = () => field().locator("li.pointed .part-name").allInnerTexts();
/** What the user can put back */
const offered = () => field().getByTitle("Add to message").allInnerTexts();
const pane = () => page.locator(".shown");
const button = (name: string) => pane().getByRole("button", { name, exact: true });
const takeOut = (name: string) => field().getByRole("button", { name: `Take ${name} out of the message` }).click();
const pears = projectLink("move", "files", "files/pears.md");

const strings = (value: unknown): string[] =>
  typeof value === "string" ? [value] : Object.values(Object(value)).flatMap(strings);

/** Sends a message, and returns what the model gets with it of what is open. */
async function say(text: string): Promise<string> {
  await message().fill(text);
  await readyToSend();
  await message().press("Enter");
  const got = () => azure.requests.flatMap(({ body }) => strings(body)).find((each) => each.includes(text));
  await expect.poll(got).toBeDefined();
  await expect.poll(() => message().inputValue()).toBe("");
  return /<open-beside [^]*(?=\n)/.exec(got()!.split(text)[0]!)?.[0] ?? "";
}

beforeEach(async () => {
  addExpert("stock", "Stock");
  await post("/api/projects", { name: "Move" });
  write("projects/move/files/pears.md", "# Pears\n\nThere are 4 crates.\n\n| Shelf | Boxes |\n|---|---|\n| West | 4 |\n| East | 7 |\n");
  await restartWith({ words: ["Here it is."], calls: [{ name: "show_beside", args: { what: "pears", asked: true } }] });
  await open();
  expect(await say("Show me the first one")).toBe("");
  await pane().getByText("There are 4 crates.").waitFor();
  await main().getByText("Here it is.").waitFor();
  await restartWith({ words: ["ok"] });
});

test("what is open goes along until the user takes it out", { tags: ["SCREEN-33", "OP-15"] }, async () => {
  await expect.poll(pointed).toEqual(["Pears"]);
  expect(await say("Why so few")).toBe(`<open-beside at="${pears}" title="Pears"/>`);
  // It stays open, so it stays in the field, but the conversation doesn't repeat it.
  expect(await pointed()).toEqual(["Pears"]);
  await main().getByText("Why so few").waitFor();
  expect(await main().locator(".message.user blockquote").count()).toBe(0);

  await takeOut("Pears");
  await expect.poll(offered).toEqual(["＋\nPears"]);
  expect(await say("Something else")).toBe("");
  await field().getByTitle("Add to message").click();
  await expect.poll(pointed).toEqual(["Pears"]);

  // Something else that is open is something new to call "this".
  await takeOut("Pears");
  await main().locator(".file-card").click();
  await pane().getByRole("link", { name: "Open its own page" }).waitFor();
  expect(await pointed()).toEqual([]);
  await button("Close").click();
  await expect.poll(pointed).toEqual([]);
  expect(await offered()).toEqual([]);
});

test("words and cells that are selected there go along, and stand in the conversation", { tags: ["SCREEN-33"] }, async () => {
  await pane().getByText("There are 4 crates.").dblclick({ position: { x: 5, y: 5 } });
  await expect.poll(pointed).toEqual(["Pears: There"]);
  await pane().getByRole("gridcell", { name: "East" }).click({ force: true });
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(pointed).toEqual(["Pears: East · 7"]);
  expect(await say("Is that right")).toBe(`<open-beside at="${pears}" title="Pears">\nShelf\tBoxes\nEast\t7\n</open-beside>`);
  await main().locator(".message.user blockquote").getByText("PearsShelf · Boxes East · 7").waitFor();
});

test("what has covered the conversation can be added once it is closed", { tags: ["SCREEN-33"] }, async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Close").click();
  await expect.poll(offered).toEqual(["＋\nPears"]);
  await field().getByTitle("Add to message").click();
  await expect.poll(pointed).toEqual(["Pears"]);
  expect(await say("Why so few")).toBe(`<open-beside at="${pears}" title="Pears"/>`);
  await expect.poll(pointed).toEqual([]);
  expect(await offered()).toEqual([]);
});

test("a table keeps its order and what is selected while something else happens", { tags: ["SCREEN-7", "SCREEN-33"] }, async () => {
  const boxes = () => pane().getByRole("gridcell").filter({ hasText: /^\d+$/ }).allInnerTexts();
  await clickPart(pane().getByRole("button", { name: "Column menu" }).last());
  await page.getByRole("menuitem", { name: "Sort descending" }).click();
  await expect.poll(boxes).toEqual(["7", "4"]);
  await pane().getByRole("gridcell", { name: "West" }).click({ force: true });
  await expect.poll(pointed).toEqual(["Pears: West"]);

  const id = await createChat({ expert: "stock" });
  await post(`/api/chats/${id}/messages`, { text: "Count the apples", model: FIRST });
  // The list on the left has heard of it, so the page has, too.
  await page.getByText("Needs you", { exact: true }).waitFor();
  expect(await pointed()).toEqual(["Pears: West"]);
  expect(await boxes()).toEqual(["7", "4"]);
});

test("a file that a message names goes along to the expert", { tags: ["SCREEN-33"] }, async () => {
  await restartWith({ words: ["`count.csv` has them."] });
  await open();
  await talkTo("Stock");
  const file = { name: "count.csv", mimeType: "text/csv", buffer: Buffer.from("Shelf,Pears\nWest,12") };
  await page.locator('input[type="file"]').first().setInputFiles(file);
  expect(await say("How many are there")).toBe("");
  await main().locator(".message.assistant .file-name").click();
  await page.getByRole("complementary", { name: "count.csv" }).getByRole("gridcell", { name: "12" }).click({ force: true });
  await expect.poll(pointed).toEqual(["count.csv: 12"]);
  expect(await say("Is this still true")).toBe('<open-beside at="count.csv" title="count.csv">\nPears\n12\n</open-beside>');
});
