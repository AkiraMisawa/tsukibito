import { expect, test } from "vitest";
import type { ChatSummary } from "../shared/chat.ts";
import { open, page, person, send } from "./browser.ts";
import { ahead } from "./conditions.ts";
import { addExpert } from "./folders.ts";
import { FIRST, get, post, put, restartWith, settle, watchUntil } from "./harness.ts";

/** What stands beside the conversation */
const pane = () => page.getByRole("complementary", { name: "Threads, tasks and files" });
const group = (name: string) => pane().getByRole("heading", { name, exact: true });
/** Titles of the requests in the list */
const titles = () => pane().locator(".request b:first-of-type").allTextContents();
const row = (title: string) => pane().locator(".request", { has: page.getByText(title, { exact: true }) });

const ask = (title: string, expert: string) => ({
  ...{ by: "ask_expert", name: "ask_expert" },
  args: { expert, title, message: `Please: ${title}` },
});

/** A project in which Stock has counted something, and Sales asks something. */
async function fill(delayMs = 0): Promise<void> {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  const stock = "Instructions for stock";
  const file = { kind: "files", name: "count.csv", content: "Shelf,Boxes\nWest,4\n" };
  await restartWith({
    words: ["Noted. ", "**Shall I sell the pears, too?** ", "There are few."],
    calls: [
      [ask("Count", "stock"), ask("Sell", "sales")],
      { by: stock, name: "save_to_project", args: file },
      { by: stock, name: "finish_request", args: { conclusion: "It is 16" } },
    ],
    delayMs,
  });
  await post("/api/projects", { name: "Move the stock" });
  await open();
  await person("Move the stock").click();
  await page.getByText("What comes first for").waitFor();
  await send("Count and sell");
}

const find = async (title: string) =>
  (await get<ChatSummary[]>("/api/chats")).find((chat) => chat.request && chat.title === title)!;

test(
  "the list says what each request needs, and finds one",
  { tags: ["PROJ-2", "PROJ-24", "PROJ-25", "PROJ-27", "PROJ-28"] },
  async () => {
    await fill();
    await group("To look at 1").waitFor();
    await group("Needs you 1").waitFor();
    expect(await titles()).toEqual(["Sell", "Count"]);
    await row("Sell").getByText("Shall I sell the pears, too?").waitFor();
    expect(await row("Sell").getByTitle("In charge").textContent()).toBe("Sales");
    await row("Count").getByText("It is 16").waitFor();
    // Copilot dates the result.
    if (ahead === 0) await row("Count").getByText("now", { exact: true }).waitFor();
    await row("Count").getByRole("img", { name: "Not opened yet" }).waitFor();

    const box = pane().getByRole("searchbox", { name: "Search the threads" });
    await box.fill("PEARS sales");
    await expect.poll(titles).toEqual(["Sell"]);
    await box.fill("count.csv");
    await expect.poll(titles).toEqual(["Count"]);
    await box.fill("apples");
    await pane().getByText("No thread fits.").waitFor();
    await box.fill("");
    await pane().getByRole("combobox", { name: "Whose threads to show" }).selectOption("Stock");
    await expect.poll(titles).toEqual(["Count"]);

    // A look at one request doesn't change what the list shows, and the result is no longer new.
    await row("Count").getByRole("link", { name: "Count It is 16" }).click();
    await pane().getByText("Please: Count").waitFor();
    await pane().locator(".file-card", { hasText: "count.csv" }).waitFor();
    await pane().getByRole("link", { name: "Back" }).click();
    await group("Done 1").waitFor();
    expect(await titles()).toEqual(["Count"]);
    await pane().getByRole("combobox", { name: "Whose threads to show" }).selectOption("All experts");
    await pane().getByRole("region").or(pane().locator(".newest")).getByRole("link", { name: "count.csv" }).click();
    await pane().getByRole("gridcell", { name: "West" }).waitFor();
  },
);

test("the screen says which step work is at", { tags: ["REQ-8", "PROJ-25"] }, async () => {
  addExpert("stock", "Stock");
  const by = "Instructions for stock";
  const names = ["Read the lists", "Compare the totals", "Write it down"];
  const { promise: until, resolve: goOn } = Promise.withResolvers<void>();
  const long = Array.from({ length: 60 }, (_, index) => `Shelf ${index + 1} is the same in both.\n\n`).join("");
  await restartWith({
    words: [long, "Which list counts?"],
    calls: [
      [ask("Compare", "stock")],
      [
        { by, name: "show_steps", args: { steps: names, done: 1 } },
        { by, name: "find_requests", args: { words: "lists" } },
      ],
    ],
    until,
  });
  await post("/api/projects", { name: "Move the stock" });
  await open();
  await person("Move the stock").click();
  await page.getByText("What comes first for").waitFor();
  await send("Compare the lists");
  await row("Compare").getByText("Compare the totals (2/3)").waitFor();

  await row("Compare").getByRole("link").click();
  const steps = pane().getByRole("region", { name: "Step 2/3" });
  const marks = () => steps.getByRole("img").evaluateAll((all) => all.map((each) => each.getAttribute("aria-label")));
  await steps.waitFor();
  expect(await steps.getByRole("listitem").allTextContents()).toEqual(names);
  expect(await marks()).toEqual(["Done", "Working", "Not begun"]);

  // The text has pushed them out of view, so the current one stands above the input. It leads back to all.
  const line = pane().getByRole("button", { name: "Compare the totals Step 2/3" });
  await line.getByRole("img", { name: "Working" }).waitFor();
  await line.click();
  await expect.poll(() => line.count()).toBe(0);
  await pane().getByText("Shelf 1 is").waitFor();
  expect(await pane().locator(".messages").evaluate((element) => element.scrollTop)).toBeLessThan(200);
  goOn();
  await expect.poll(marks).toEqual(["Done", "Needs you", "Not begun"]);
  expect(await line.count()).toBe(0);
  await pane().getByText("Which list counts?").scrollIntoViewIfNeeded();
  await line.getByRole("img", { name: "Needs you" }).waitFor();

  // When the user ends it, nothing says that the rest was done.
  await pane().getByRole("button", { name: "Mark as done" }).click();
  await expect.poll(() => line.count()).toBe(0);
  expect(await marks()).toEqual(["Done", "Not begun", "Not begun"]);
});

test("the user puts requests away", { tags: ["PROJ-26"] }, async () => {
  await fill();
  await group("Needs you 1").waitFor();
  await settle();
  await row("Sell").hover();
  await pane().getByRole("button", { name: 'Put "Sell" away' }).click();
  await group("Put away 1").waitFor();
  expect(await group("Needs you 1").count()).toBe(0);
  await expect.poll(() => person("Move the stock").textContent()).not.toContain("Needs you");
  expect(await titles()).toEqual(["Count"]);

  // Of what has ended, the list shows only the latest at first.
  await group("Put away 1").getByRole("button").click();
  await expect.poll(titles).toEqual(["Count", "Sell"]);
  await row("Sell").hover();
  await pane().getByRole("button", { name: 'Get "Sell" back' }).click();
  await group("Needs you 1").waitFor();

  const { id } = await find("Sell");
  await put(`/api/chats/${id}/tidied`, { tidied: true });
  const goesOn = Promise.withResolvers<void>();
  await restartWith({ words: ["Sold ", "them all"], until: goesOn.promise });
  await post(`/api/chats/${id}/messages`, { text: "Sell them all", model: FIRST });
  const refused = await put(`/api/chats/${id}/tidied`, { tidied: true });
  expect((await refused.json()).error.code).toBe("busy");
  await group("Working 1").waitFor();
  goesOn.resolve();
  await watchUntil(id, (s) => !s.running);
  await row("Sell").getByText("Sold them all").waitFor();
  expect((await put("/api/chats/none/tidied", { tidied: true })).status).toBe(404);
});

test("a menu in the list does what the user wants with a thread", { tags: ["THREAD-8", "THREAD-9"] }, async () => {
  await fill();
  await group("Needs you 1").waitFor();
  await settle();
  const menu = (title: string) => pane().getByRole("group", { name: `More for "${title}"` });
  const openMenu = async (title: string) => {
    await row(title).hover();
    await row(title).getByRole("button", { name: `More for "${title}"` }).click();
    await menu(title).waitFor();
  };
  const items = (title: string) => menu(title).getByRole("button").evaluateAll((all) => all.map((each) => each.ariaLabel));
  const field = pane().getByRole("textbox", { name: "Title" });

  await openMenu("Count");
  expect(await items("Count")).toEqual(["Rename", "Put away", "Delete"]);
  await page.keyboard.press("Escape");
  await openMenu("Sell");
  expect(await items("Sell")).toEqual(["Rename", "Mark as done", "Put away", "Delete"]);
  await page.keyboard.press("r");
  await expect.poll(() => field.inputValue()).toBe("Sell");

  // The field stays where it is while the thread gets into another group.
  await field.fill("Sell the p");
  await post(`/api/chats/${(await find("Sell")).id}/finish`, {});
  await expect.poll(() => person("Move the stock").textContent()).not.toContain("Needs you");
  await field.pressSequentially("ears");
  await page.keyboard.press("Enter");
  // Either of them can have ended last.
  await expect.poll(async () => (await titles()).toSorted()).toEqual(["Count", "Sell the pears"]);
  expect(await group("Needs you 1").count()).toBe(0);

  await openMenu("Count");
  await menu("Count").getByRole("button", { name: "Put away" }).click();
  await group("Put away 1").getByRole("button").click();
  await openMenu("Count");
  await menu("Count").getByRole("button", { name: "Get back" }).click();
  await expect.poll(() => group("Put away 1").count()).toBe(0);

  await openMenu("Count");
  await page.keyboard.press("Backspace");
  await menu("Count").getByRole("button", { name: "Cancel" }).click();
  await menu("Count").getByRole("button", { name: "Delete" }).click();
  await menu("Count").getByText("This can't be undone.").waitFor();
  await menu("Count").getByRole("button", { name: "Delete" }).click();
  await expect.poll(titles).toEqual(["Sell the pears"]);
});
