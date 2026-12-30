import { join } from "node:path";
import { expect, test } from "vitest";
import type { ChatSummary } from "../shared/chat.ts";
import { message, open, page, person, posts, send } from "./browser.ts";
import type { Call, FakeOptions } from "./fake-azure.ts";
import { addExpert } from "./folders.ts";
import { createChat, get, home, host, post, restartWith, settle } from "./harness.ts";
import { say } from "./published.ts";

const STOCK = "Instructions for stock";
const SALES = "Instructions for sales";

/** What stands beside the conversation */
const pane = () => page.getByRole("complementary", { name: "Threads, tasks and files" });
const row = (title: string) => pane().locator(".request", { has: page.getByText(title, { exact: true }) });
const titles = () => pane().locator(".request b:first-of-type").allTextContents();
/** What whoever is in charge has asked someone else */
const asked = () => pane().locator(".call");
/** Who works on what is shown */
const crew = async (where: ReturnType<typeof pane>) => ({
  lead: await where.getByTitle("In charge").allTextContents(),
  helpers: await where.getByTitle("Helps").allTextContents(),
});

/** Who is in charge of the open thread, where the user can change it */
const lead = () => pane().getByRole("combobox", { name: "In charge" });
const leader = () => lead().evaluate((select: HTMLSelectElement) => select.selectedOptions[0]!.text);

const ask = (by: string, expert: string, title: string, message: string): Call => ({
  by,
  name: "ask_expert",
  args: { expert, title, message },
});
const topic = [
  ask("Like the manager of an entertainer", "stock", "Missing pears", "Find out why pears are missing"),
  ask(STOCK, "sales", "Pears sold", "How many pears were sold?"),
];

/** Asks for a topic that stock is in charge of, and for which stock needs sales */
async function begin(options: Partial<FakeOptions>): Promise<void> {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  await restartWith({ words: ["ok"], calls: topic, ...options });
  await post("/api/projects", { name: "Move the stock" });
  await open();
  await person("Move the stock").click();
  await page.getByText("What comes first for").waitFor();
  await send("Why are pears missing?");
}

test(
  "a thread shows who works on it, and what they have asked each other",
  { tags: ["THREAD-2", "THREAD-5", "PROJ-25", "PROJ-27"] },
  async () => {
    const { promise: until, resolve: goOn } = Promise.withResolvers<void>();
    const finish = (by: string, conclusion: string): Call => ({ by, name: "finish_request", args: { conclusion } });
    const calls = [...topic, finish(SALES, "Seven"), finish('state=\\"done\\"', "All were sold")];
    await begin({ words: ["Seven ", "were sold"], calls, until });
    await expect.poll(() => crew(row("Missing pears"))).toEqual({ lead: ["Stock"], helpers: ["Sales"] });
    await pane().getByRole("heading", { name: "Working 1" }).waitFor();
    expect(await titles()).toEqual(["Missing pears"]);
    // Whoever helps finds the thread, too.
    await pane().getByRole("combobox", { name: "Whose threads to show" }).selectOption("Sales");
    expect(await titles()).toEqual(["Missing pears"]);

    await row("Missing pears").getByRole("link").first().click();
    await asked().getByText("Asked Sales Pears sold").waitFor();
    await asked().getByText("How many pears were sold?").waitFor();
    await asked().getByText("Sales is working on it.").waitFor();
    expect(await leader()).toBe("Stock");
    expect(await lead().isDisabled()).toBe(true);
    expect(await pane().getByTitle("Helps").allTextContents()).toEqual(["Sales"]);

    goOn();
    await asked().getByText("Seven were sold").waitFor();
    // The part says whose question it answers.
    await asked().getByRole("link", { name: "Pears sold" }).click();
    await pane().getByText("Helps with Missing pears").waitFor();
    await pane().locator(".line", { hasText: "How many pears were sold?" }).getByText("Stock", { exact: true }).waitFor();
    await pane().getByRole("link", { name: "Missing pears" }).click();
    await pane().getByRole("link", { name: "Back" }).click();
    await row("Missing pears").getByText("All were sold").waitFor();
    expect(await titles()).toEqual(["Missing pears"]);
  },
);

test("the first message of a request shows its files", { tags: ["FILE-4"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["ok"], calls: topic.slice(0, 1) });
  await open();
  await page.locator("input[type=file]").setInputFiles({ name: "count.txt", mimeType: "text/plain", buffer: Buffer.from("96") });
  await send("Why are pears missing?");
  await settle();
  await page.getByRole("link", { name: "Missing pears", exact: true }).click();
  await page.locator(".line", { hasText: "Find out why pears are missing" }).getByText("count.txt", { exact: true }).waitFor();
});

test("the permission of the one who helps is given in the thread, or beside it", { tags: ["THREAD-4"] }, async () => {
  const visit = { by: SALES, name: "draw_graph", args: { title: "Sales", url: "https://example.com/sales.csv" } };
  await begin({ calls: [...topic, visit] });
  await pane().getByRole("heading", { name: "Needs you 1" }).waitFor();
  const question = page.getByRole("region", { name: "Question" });
  await page.getByRole("main").getByRole("region", { name: "Question" }).getByText("example.com").first().waitFor();
  await expect.poll(() => question.count()).toBe(1);
  // It moves to the thread once that is open.
  await row("Missing pears").getByRole("link").first().click();
  await pane().getByRole("region", { name: "Question" }).waitFor();
  await expect.poll(() => question.count()).toBe(1);
  await question.getByRole("button", { name: "Deny" }).click();
  await expect.poll(() => question.count()).toBe(0);
});

test("a thread says wherever it stands how much of it is verified", { tags: ["DEV-47"] }, async () => {
  await begin({ calls: [topic[0]!] });
  // The line in the conversation of the project
  const begun = page.locator(".begun", { hasText: "Missing pears" });
  await begun.waitFor();
  const { id } = (await get<ChatSummary[]>("/api/chats")).find(({ title }) => title === "Missing pears")!;
  // Without conditions, there is nothing to say.
  await row("Missing pears").waitFor();
  expect(await page.getByText(/^Verified/).count()).toBe(0);

  const { conditions } = await host.agent;
  const wanted = ["All shelves are counted", "The report adds up", "It is quick"].map((what) => ({ what, how: "a look", from: { user: true as const } }));
  const [first, , last] = conditions.name(id, wanted).conditions;
  conditions.addEvidence(id, first!.id, { id: "", holds: true, byUser: true, said: "", at: new Date().toISOString(), files: {} });
  conditions.drop(id, last!.id);
  await begun.getByText("Verified 1/2").waitFor();
  await row("Missing pears").getByText("Verified 1/2").waitFor();
  await begun.click();
  await pane().locator(".topic").getByText("Verified 1/2").waitFor();
});

test("a thread waits for its project rather than jump there", { tags: ["PROJ-2"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["ok"] });
  await post("/api/projects", { name: "Move the stock" });
  const id = await createChat({ project: "move-the-stock", expert: "stock" });
  await say(id);
  await open();
  const address = `${page.url()}#${id}`;
  // The page before would ask for the list and the thread, too.
  await page.goto("about:blank");
  const seen: string[] = [];
  page.on("request", (request) => void (request.url().endsWith(`/chats/${id}/events`) && seen.push("the thread")));
  const { promise: until, resolve: goOn } = Promise.withResolvers<void>();
  await page.route("**/api/chats?*", async (route) => {
    await until;
    seen.push("the list");
    await route.continue();
  });
  const asked = page.waitForRequest("**/api/chats?*");
  await page.goto(address);
  await asked;
  // By then, everything that is on the screen without the list has asked for what it shows.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  goOn();
  await pane().waitFor();
  await expect.poll(() => seen).toContain("the thread");
  expect(seen[0]).toBe("the list");
});

test("the thread above a post says how it stands, and opens", { tags: ["THREAD-6", "SCREEN-18"] }, async () => {
  const { promise: until, resolve: goOn } = Promise.withResolvers<void>();
  const steps = ["Count", "Sum up", "Compare", "Correct", "Check", "Publish", "Tell sales"];
  const show: Call = { by: STOCK, name: "show_steps", args: { steps, done: 2 } };
  const file: Call = { by: STOCK, name: "save_to_project", args: { kind: "files", name: "pears.csv", content: "4" } };
  await begin({ words: ["Four ", "pears"], calls: [topic[0]!, show, file], until });
  const main = page.getByRole("main");
  const peek = page.locator(".peek:popover-open");
  const begun = main.getByRole("link", { name: "Working Missing pears Stock" });
  await begun.hover();
  await peek.getByText("Compare").waitFor();
  expect(await peek.locator("p, li").allTextContents()).toEqual([
    ...["1 earlier step", "Sum up", "Compare", "Correct", "Check", "2 more"],
  ]);

  // An open window follows the thread. It goes away with the mouse.
  goOn();
  await peek.getByText("Four pears").waitFor();
  await page.mouse.move(0, 0);
  await expect.poll(() => peek.count()).toBe(0);

  const link = posts().getByRole("link", { name: "Missing pears" });
  await link.hover();
  await peek.getByText("Four pears").waitFor();
  await peek.getByRole("link", { name: "pears.csv" }).waitFor();
  // The mouse can go into the window.
  await peek.getByRole("link", { name: "Open the thread" }).hover();
  await peek.getByRole("link", { name: "Open the thread" }).click();
  await pane().getByText("Find out why pears are missing").waitFor();
  await expect.poll(() => link.getAttribute("interestfor")).toBe(null);

  // It also opens where the pane was closed.
  await page.keyboard.press("ControlOrMeta+.");
  await expect.poll(() => pane().count()).toBe(0);
  await link.hover();
  await peek.waitFor();
  await link.click();
  await pane().getByRole("heading", { name: "Missing pears" }).waitFor();
  await expect.poll(() => peek.count()).toBe(0);
});

test("the user puts someone else in charge of a thread", { tags: ["THREAD-7", "ASK-1"] }, async () => {
  const questions = [{
    ...{ question: "Which month counts?", reason: "It is complete" },
    options: [{ label: "May", recommended: true }, { label: "June" }],
  }];
  const steps: Call = { by: STOCK, name: "show_steps", args: { steps: ["Count", "Compare"], done: 1 } };
  const decide: Call = { by: STOCK, name: "ask_for_decision", args: { questions } };
  await begin({ words: ["Two are missing"], calls: [topic[0]!, steps, decide] });
  await row("Missing pears").getByRole("link").first().click();
  await expect.poll(leader).toBe("Stock");
  // The thread moves beside its conversation a moment after it has opened.
  await expect.poll(() => lead().locator("option").allTextContents()).toEqual(["Stock", "tsukibito", "Sales"]);
  await lead().selectOption("Sales");

  // The thread goes on where it was, and so does the question.
  await pane().getByText("Sales is in charge now instead of Stock.").waitFor();
  expect(await leader()).toBe("Sales");
  expect(await pane().getByTitle("Helps").allTextContents()).toEqual(["Stock"]);
  const said = pane().locator(".line", { hasText: "Two are missing" });
  const former = said.first();
  const labels = (all: Element[]) => all.map((each) => each.getAttribute("aria-label"));
  const marks = () => pane().locator(".steps").getByRole("img").evaluateAll(labels);
  await expect.poll(marks).toEqual(["Done", "Needs you"]);
  await page.getByRole("main").getByRole("link", { name: "Needs you Missing pears Sales" }).waitFor();

  // What the former one has said is quoted with the name.
  await former.hover();
  await former.getByRole("button", { name: "Reply to Stock" }).click();
  await pane().getByPlaceholder("Reply to Sales").fill("Which two?");
  await page.keyboard.press("Enter");
  const own = pane().locator(".message.user", { hasText: "Which two?" });
  await expect.poll(() => own.locator("blockquote").textContent()).toBe("StockTwo are missing");
  await said.nth(1).getByRole("button", { name: "Reply to Sales" }).waitFor();

  await pane().getByRole("button", { name: /May/ }).click();
  await expect.poll(() => pane().locator(".message.user").last().textContent()).toContain("May");
  await pane().getByRole("link", { name: "Back" }).click();
  await expect.poll(() => crew(row("Missing pears"))).toEqual({ lead: ["Sales"], helpers: ["Stock"] });
});

test("the user sees what was read and learnt, opens it beside the conversation and takes it back", { tags: ["KNOW-7", "KNOW-8"] }, async () => {
  const at = (file: string) => join(home, "experts/stock/knowledge", file);
  const create = { by: STOCK, name: "create", args: { path: at("pears.md"), file_text: "# Pears come in bags\n\nSeven each" } };
  const calls = [topic[0]!, { by: STOCK, name: "view", args: { path: at("facts.md") } }, create];
  await begin({ words: ["In ", "bags"], calls });
  await page.getByRole("button", { name: "Allow once" }).click();
  // The result in the conversation of the project shows the same as the thread.
  const talk = page.locator(".half:not(.pane)");
  await talk.getByText("Stock learnt").waitFor();
  await talk.getByRole("link", { name: "facts" }).click();
  await pane().getByText("Body of the facts about stock").waitFor();
  await pane().getByRole("link", { name: "What Stock knows" }).waitFor();

  await pane().getByRole("link", { name: "Back" }).click();
  await pane().getByRole("link", { name: "Pears come in bags" }).click();
  await pane().getByText("Seven each").waitFor();
  await pane().getByText("Learnt in Missing pears").waitFor();
  await pane().getByRole("link", { name: "Missing pears" }).click();
  await pane().getByRole("button", { name: "Undo" }).click();
  await pane().getByText("Undone").waitFor();
  await talk.getByText("Undone").waitFor();
  expect(await page.getByRole("link", { name: "Pears come in bags" }).count()).toBe(0);

  // It stays below its reply, also once someone else is in charge.
  await lead().selectOption("Sales");
  await pane().getByText("Sales is in charge now").waitFor();
  await pane().getByText("Stock learnt").waitFor();
});

test("a message about what someone else has made goes to whoever is in charge", { tags: ["PROJ-41", "THREAD-4"] }, async () => {
  const save = { kind: "files", name: "count.csv", content: "Shelf,Pears\nWest,7\n" };
  const conclude = { by: SALES, name: "finish_request", args: { conclusion: "Seven" } };
  await begin({ words: ["ok"], calls: [...topic, { by: SALES, name: "save_to_project", args: save }, conclude] });
  await pane().getByRole("link", { name: "count.csv" }).first().click();
  await page.getByTitle("Add to message").click();
  await page.getByText("Goes straight to Stock.").waitFor();
});

test("the user gives a thread another title, and gets one suggested", { tags: ["THREAD-8", "SCREEN-23"] }, async () => {
  const suggestion = Promise.withResolvers<void>();
  await begin({ judge: () => "Find the missing pears" });
  await settle();
  await row("Missing pears").getByRole("link").first().click();
  const heading = (name: string) => pane().getByRole("heading", { name, exact: true });
  const field = pane().getByRole("textbox", { name: "Title" });

  await heading("Missing pears").getByRole("button").click();
  await field.fill("Something else");
  await page.keyboard.press("Escape");
  await heading("Missing pears").waitFor();

  // Leaving the field saves it, and an empty title changes nothing.
  await heading("Missing pears").getByRole("button").click();
  await field.fill("Pears");
  await message().first().click();
  await heading("Pears").getByRole("button").click();
  await field.fill("");
  await page.keyboard.press("Enter");
  await heading("Pears").waitFor();

  await page.route("**/title-suggestion", async (route) => {
    await suggestion.promise;
    await route.continue();
  });
  await heading("Pears").getByRole("button").click();
  await pane().getByRole("button", { name: "Suggest a title" }).click();
  await pane().getByRole("button", { name: "Looking for a title…" }).waitFor();
  suggestion.resolve();
  await expect.poll(() => field.inputValue()).toBe("Find the missing pears");
  await page.keyboard.press("Enter");
  await heading("Find the missing pears").waitFor();
  await pane().getByRole("link", { name: "Back" }).click();
  await expect.poll(titles).toEqual(["Find the missing pears"]);
});
