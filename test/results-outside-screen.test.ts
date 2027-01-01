import { utimesSync } from "node:fs";
import { expect, test } from "vitest";
import { projectLink } from "../shared/places.ts";
import { OUTSIDE } from "../shared/projects.ts";
import { message, open, page, posts, reply, send, tab } from "./browser.ts";
import type { Call } from "./fake-azure.ts";
import { addExpert, write } from "./folders.ts";
import { createChat, FIRST, post, put, restartWith, settle } from "./harness.ts";

// What is made outside of projects opens beside the conversation, and everything that was made has one list.

const STOCK = "Instructions for stock";
const main = () => page.getByRole("main");
const pane = () => page.locator(".shown");
const button = (name: string) => pane().getByRole("button", { name, exact: true });
const rows = () => main().locator("li b").allInnerTexts();
const save = (by: string, args: object): Call => ({ by, name: "save_result", args });
const ask: Call = {
  by: "ask_expert",
  name: "ask_expert",
  args: { expert: "stock", title: "Count the shelves", message: "Please count" },
};

test("a result opens beside the conversation in which it was made", { tags: ["PROJ-74"] }, async () => {
  addExpert("stock", "Stock");
  const report = { name: "gaps.md", content: "# Gaps of the week\n\nThe west has gaps.\n\n![Gaps](gaps.csv)\n" };
  await restartWith({
    words: ["See `gaps.md`"],
    calls: [ask, save(STOCK, { name: "gaps.csv", content: "Shelf,Gap\nWest,4\n" }), save(STOCK, report)],
  });
  await open();
  await send("Where are gaps?");
  await posts().waitFor();
  await posts().locator(".file-card", { hasText: "Gaps of the week" }).click();
  await pane().getByText("The west has gaps.").waitFor();
  // The table that the report shows is a result, too.
  await pane().getByRole("gridcell", { name: "West" }).waitFor();
  expect(await pane().getByRole("heading", { level: 2 }).innerText()).toBe("Gaps of the week");
  // Only a project has something that everybody has to know of.
  expect(await button("Pin").count()).toBe(0);
  await button("Close").click();

  // Its name in a reply opens it as well.
  await reply().getByRole("link", { name: "gaps.md" }).last().click();
  await pane().getByText("The west has gaps.").waitFor();

  // What changes meanwhile is there at once.
  const change = { name: "gaps.md", part: "The west has gaps", content: "The east has gaps" };
  await restartWith({ words: ["Now the east"], calls: [{ name: "read_results", args: { file: "files/gaps.md" } }, save("ask_expert", change)] });
  await message().fill("I meant the east");
  await message().press("Enter");
  await pane().getByText("The east has gaps.").waitFor();
  await pane().getByRole("combobox", { name: "Versions" }).selectOption("1");
  await pane().getByText("The west has gaps.").waitFor();

  await button("Delete").click();
  await pane().getByText("This can't be undone.").waitFor();
  await button("Delete").click();
  // The list of all results follows, and the card is no longer one.
  await expect.poll(() => pane().locator("li b").allInnerTexts()).toEqual(["gaps.csv"]);
  await main().getByText('"gaps.md" is no longer here.').first().waitFor();
});

test("one list has what all conversations have made", { tags: ["PROJ-75"] }, async () => {
  addExpert("stock", "Stock");
  const words = ["ok"];
  await restartWith({ words, calls: [save(STOCK, { name: "gaps.csv", content: "Shelf,Gap\nWest,4\n" })] });
  for (const name of ["Move", "Old"]) await post("/api/projects", { name });
  const plan = write("projects/move/files/plan.md", "# Plan of the move\n\nFirst the west");
  const noon = new Date("2026-03-04T12:00:00");
  utimesSync(plan, noon, noon);
  write("projects/move/memory/limit.md", "# At most 5");
  write("projects/old/files/former.md", "# Former plan");
  await put("/api/projects/old/state", { state: "archived" });
  await post(`/api/chats/${await createChat({ expert: "stock" })}/messages`, { text: "Count the shelves", model: FIRST });
  await settle();

  await open();
  await tab("Results").click();
  await expect.poll(rows).toEqual(["gaps.csv", "Plan of the move"]);
  expect(await main().getByRole("heading").nth(1).innerText()).toMatch(/^Wed, Mar 4/);
  expect(await main().getByRole("listitem").nth(0).innerText()).toMatch(/Outside of projects\s+Stock/);

  // By words of its conversation and its expert, by its kind, and by its project
  const search = main().getByRole("searchbox");
  await search.fill("shelves stock");
  await expect.poll(rows).toEqual(["gaps.csv"]);
  await search.fill("figs");
  await main().getByText("Nothing found").waitFor();
  await search.fill("");
  await main().getByRole("button", { name: "Reports 1" }).click();
  await expect.poll(rows).toEqual(["Plan of the move"]);
  await main().getByRole("combobox", { name: "Place" }).selectOption("Outside of projects");
  await main().getByText("Nothing found").waitFor();
  await main().getByRole("button", { name: "All 1" }).click();
  await expect.poll(rows).toEqual(["gaps.csv"]);
  await main().getByRole("combobox", { name: "Place" }).selectOption("Everywhere");

  // It opens beside the list, also what a project has.
  await main().getByText("Plan of the move").click();
  await pane().getByText("First the west").waitFor();
  await main().getByText("gaps.csv").click();
  await pane().getByRole("gridcell", { name: "West" }).waitFor();
  await page.keyboard.press("Escape");
  await expect.poll(() => pane().count()).toBe(0);
  await main().getByText("gaps.csv").click();
  await button("Delete").click();
  await pane().getByText("This can't be undone.").waitFor();
  await button("Delete").click();
  await expect.poll(rows).toEqual(["Plan of the move"]);
  expect(await pane().count()).toBe(0);
});

test("a result has an address of its own", { tags: ["PROJ-75"] }, async () => {
  await open();
  await tab("Results").click();
  await main().getByText("There are no results yet").waitFor();
  write("outside/files/week 52/gaps.md", "# Gaps of the week\n\nThe west has gaps.");
  await page.evaluate((link) => void (location.hash = link), projectLink(OUTSIDE, "files", "files/week 52/gaps.md"));
  await pane().getByText("The west has gaps.").waitFor();
  await expect.poll(rows).toEqual(["Gaps of the week"]);
  await button("Close").click();
  await expect.poll(() => pane().count()).toBe(0);
  expect(new URL(page.url()).hash).toBe("#results");
});
