import { utimesSync } from "node:fs";
import { beforeEach, expect, test } from "vitest";
import { projectLink } from "../shared/places.ts";
import type { TaskView } from "../shared/tasks.ts";
import { message, open, page, person, readyToSend } from "./browser.ts";
import type { Call } from "./fake-azure.ts";
import { addExpert, write } from "./folders.ts";
import { createChat, FIRST, get, post, restartWith, settle } from "./harness.ts";

// The user wants to see something, and tsukibito opens it beside the conversation.

const main = () => page.getByRole("main");
const card = (name: string) => main().locator(".file-card").filter({ hasText: name });
/** What stands beside the conversation, by its title */
const beside = (name: string) => page.getByRole("complementary", { name, exact: true });
const button = (name: string) => page.locator(".shown").getByRole("button", { name, exact: true });
const title = () => page.locator(".shown > header h2").allTextContents();
const address = () => new URL(page.url()).hash;
const show = (what: string, asked = true): Call => ({ name: "show_beside", args: { what, asked } });

/** Writes a file of a project that was changed some days ago. */
function addFile(name: string, text: string, days: number): void {
  const time = new Date(Date.now() - days * 24 * 60 * 60_000);
  utimesSync(write(`projects/move/files/${name}`, text), time, time);
}

/** The user writes a message, and tsukibito shows these before it answers. */
async function say(...calls: (Call | Call[])[]): Promise<void> {
  await restartWith({ words: ["Here it is."], calls });
  await open();
  await message().fill("Show me");
  await readyToSend();
  await message().press("Enter");
  await main().getByText("Here it is.").waitFor();
}

beforeEach(async () => {
  addExpert("stock", "Stock");
  await post("/api/projects", { name: "Move" });
  addFile("january.md", "# Pears in January\n\nThere are 5 crates", 1);
  addFile("december.md", "# Pears in December\n\nThere are 4 crates", 3);
});

test("what the user wants to see opens, and a click changes to what else it can be", { tags: ["OP-12", "OP-13", "OP-14"] }, async () => {
  await say(show("pears"));
  await beside("Pears in January").getByText("There are 5 crates").waitFor();
  await card("Pears in January").getByText("Open beside the conversation").waitFor();
  // It stands below what tsukibito says about it.
  const order = await main().locator(".message.assistant, .file-card").evaluateAll((all) => all.map((each) => each.className));
  expect(order).toEqual(["message assistant", "file-card"]);
  expect(await main().locator(".line:has(.file-card) .name").count()).toBe(0);

  await button("Pears in December").click();
  await beside("Pears in December").getByText("There are 4 crates").waitFor();
  await button("Pears in January").click();
  await beside("Pears in January").waitFor();
  expect(await button("Back").count()).toBe(0);
  expect(address()).toBe("");

  await button("Close").click();
  await expect.poll(title).toEqual([]);
  // A reload opens nothing, but the card does.
  await page.reload();
  await card("Pears in January").getByText("File").waitFor();
  expect(await title()).toEqual([]);
  await card("Pears in January").click();
  await beside("Pears in January").getByText("There are 5 crates").waitFor();
});

test("Back and Escape lead to what was open before, and then close it", { tags: ["SCREEN-32"] }, async () => {
  await say(show("#project/move/files"), show("#usage"));
  await expect.poll(title).toEqual(["Usage"]);
  await button("Back").click();
  await beside("Move · Files").getByRole("link", { name: /Pears in December/ }).click();
  await beside("Pears in December").getByText("There are 4 crates").waitFor();
  expect(address()).toBe("");
  await message().press("Escape");
  await expect.poll(title).toEqual(["Move · Files"]);
  // A field in it keeps the key.
  await beside("Move · Files").getByRole("searchbox", { name: "Find a file" }).press("Escape");
  expect(await title()).toEqual(["Move · Files"]);
  await message().press("Escape");
  await expect.poll(title).toEqual([]);

  await card("Usage").click();
  await page.locator(".shown").getByRole("link", { name: "Open its own page" }).click();
  await expect.poll(address).toBe("#usage");
  await expect.poll(title).toEqual([]);
});

test("what a page does by itself stays beside the conversation, too", { tags: ["SCREEN-32"] }, async () => {
  await say(show("#week"));
  await beside("Look back").getByRole("button", { name: "Week after" }).and(page.locator(":disabled")).waitFor();
  await button("Week before").click();
  await beside("Look back").getByText("Last week").first().waitFor();
  await button("Week after").click();
  await beside("Look back").getByText("This week").first().waitFor();
  expect(address()).toBe("");
});

test("nothing opens by itself but for a message of the user who wants to see it", { tags: ["OP-14"] }, async () => {
  await say(show("pears", false));
  expect(await title()).toEqual([]);
  await card("Pears in January").click();
  await expect.poll(title).toEqual(["Pears in January"]);

  // The user has asked for it, but looks at something else when it comes.
  await restartWith({ words: ["Here it is."], calls: [show("december")] });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Show me", model: FIRST });
  await settle();
  await page.goto(new URL(`#${id}`, page.url()).href);
  await card("Pears in December").waitFor();
  expect(await title()).toEqual([]);
});

test("in a project it opens beside its conversation, with the message field in view", { tags: ["OP-12", "SCREEN-32"] }, async () => {
  await restartWith({ words: ["Here it is."], calls: [show("pears")] });
  await open();
  await person("Move").click();
  await page.getByRole("heading", { name: "Move" }).waitFor();
  const own = page.getByRole("complementary", { name: "Threads, tasks and files" });
  await own.waitFor();
  await message().fill("Show me the pears");
  await readyToSend();
  await message().press("Enter");
  await beside("Pears in January").getByText("There are 5 crates").waitFor();
  await message().waitFor();
  // There is no room for three.
  await own.waitFor({ state: "hidden" });
  await button("Close").click();
  await own.waitFor();
});

test("every page can stand beside a conversation", { tags: ["OP-12", "SCREEN-32"] }, async () => {
  const task = { title: "Weigh the plums", minutes: 60, asker: "Mara", due: null, dueTime: null, start: null, day: null, source: "", project: null };
  await post("/api/tasks", task);
  const { tasks } = await get<TaskView>("/api/tasks");
  const request = await createChat({ expert: "stock" });
  const topic = await createChat({ project: "move" });
  for (const id of [request, topic]) await post(`/api/chats/${id}/messages`, { text: "Count the figs", model: FIRST });
  await settle();
  /** The address, the title, and something that only this page has */
  const pages: [link: string, title: string, text: string][] = [
    ["#requests", "All requests", "Count the figs"],
    ["#reviews", "Reviews", "Change the standards"],
    ["#standards", "Standards", "What must hold"],
    ["#triggers", "Automatic work", "Nothing"],
    ["#archive", "Archive", "No project is archived."],
    ["#tasks", "Tasks", "Weigh the plums"],
    ["#tasks/calendar", "Tasks", "Calendars"],
    [`#tasks/list/${tasks[0]!.id}`, "Weigh the plums", "Mark as done"],
    ["#day", "Meetings and plan: today", "Calendar"],
    ["#settings", "Settings", "Appearance"],
    ["#settings/json", "Settings", "{"],
    ["#expert/stock/requests", "Stock · Requests", "Count the figs"],
    ["#expert/stock/triggers", "Stock · Automatic work", ""],
    ["#expert/stock/knowledge", "Stock · What it knows", "Procedure"],
    ["#expert/stock/settings", "Stock · Settings", ""],
    ["#expert/stock/knowledge/knowledge%2Ffacts.md", "facts", "Body of the facts about stock"],
    ["#project/move", "Move · Threads", "Earlier conversations"],
    ["#project/move/tasks", "Move · Tasks", ""],
    ["#project/move/triggers", "Move · Automatic work", ""],
    ["#project/move/settings", "Move · Settings", "General"],
    [projectLink("move", "files", "files/december.md"), "Pears in December", "There are 4 crates"],
    [`#${request}`, "Count the figs", "ok"],
    [`#${topic}`, "Count the figs", "ok"],
  ];
  await say(pages.map(([link]) => show(link)));
  for (const [link, name, text] of pages) {
    await main().locator(`.file-card[href="${link}"]`).click();
    await expect.poll(title, { message: link }).toEqual([name]);
    if (text) await beside(name).getByText(text).first().waitFor();
    // The conversation stays the main content of the window.
    expect(await main().count(), link).toBe(1);
  }
});
