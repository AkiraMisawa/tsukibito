import { expect, test } from "vitest";
import type { ChatSummary } from "../shared/chat.ts";
import { message, open, page, person, readyToSend, send, tab, watchNotifications } from "./browser.ts";
import { addExpert } from "./folders.ts";
import { azure, createChat, FIRST, get, post, restartWith, settle } from "./harness.ts";

const card = () => page.getByRole("region", { name: "Decision" });
const own = () => page.locator(".message.user").last();
const pane = () => page.getByRole("complementary", { name: "Requests, tasks and files" });
const press = (name: string) => card().getByRole("button", { name, exact: true }).click();

const option = (label: string, effect: string, recommended?: true) => ({ label, effect, recommended });
const DAY = {
  question: "Which day counts?",
  options: [option("The day of the trade", "Two places change", true), option("The day of the payment", "One does")],
  reason: "The others do so already.",
};
const STAY = {
  question: "How long does the old way stay?",
  options: [option("For a month", "Both are there", true), option("Not at all", "Nothing to go back to")],
  reason: "A month shows every difference.",
};
const SHELVES = {
  question: "Which shelves shall I count again?",
  columns: ["Shelf", "Boxes"],
  options: [
    { label: "West", values: ["4"], recommended: true },
    { label: "East", values: ["9"] },
    { label: "Cellar", values: ["1"] },
  ],
  reason: "It has changed the most.",
};
const inquire = (by: string, ...questions: object[]) => ({ by, name: "ask_for_decision", args: { questions } });
const ask = { by: "ask_expert", name: "ask_expert", args: { expert: "stock", title: "Count", message: "Count" } };

/** A project in which something asks the user after the first message */
async function begin(...calls: { by: string; name: string; args: object }[]): Promise<void> {
  addExpert("stock", "Stock");
  await restartWith({ words: ["**It is** 16 boxes"], calls });
  await post("/api/projects", { name: "Move the stock" });
  await open();
  await person("Move the stock").click();
  await page.getByText("What comes first for").waitFor();
  await send("Count the stock");
}

test(
  "the user answers an expert with one press, or in their own words",
  { tags: ["ASK-1", "ASK-2", "ASK-4", "ASK-6", "PROJ-25"] },
  async () => {
    await begin(ask, inquire("Instructions for stock", DAY));
    await card().getByRole("heading", { name: "Which day counts?" }).waitFor();
    await card().getByText("Why The others do so already.").waitFor();
    expect(await card().getByRole("button", { name: "The day of the trade" }).textContent()).toContain("Recommended");
    await pane().getByText("Stock Which day counts?").waitFor();
    await settle();

    const other = card().getByRole("textbox", { name: 'Another answer to "Which day counts?"' });
    await other.fill("The day of the order");
    const before = azure.requests.length;
    await other.press("Enter");
    await own().getByText("The day of the order").waitFor();
    expect(await own().locator("blockquote").textContent()).toBe("Which day counts?");
    await page.getByText("has an answer for you.").waitFor();
    await expect.poll(() => card().count()).toBe(0);
    await settle();
    expect(azure.requests).toHaveLength(before + 1);
  },
);

test("the user decides several things at once", { tags: ["ASK-1", "ASK-2", "ASK-3", "REQ-5"] }, async () => {
  await begin(inquire("ask_expert", DAY, STAY));
  await card().getByRole("heading", { name: "2. How long does the old way stay?" }).waitFor();
  await settle();
  // tsukibito's question makes the project one that needs the user, and nothing has to wait for it.
  await expect.poll(() => person("Move the stock").textContent()).toContain("Needs you");
  await send("What is a pear?");
  await settle();

  const radio = (name: RegExp) => card().getByRole("radio", { name });
  expect(await radio(/The day of the trade/).isChecked()).toBe(true);
  await card().getByText("The day of the payment").click();
  const other = card().getByRole("textbox", { name: 'Another answer to "How long does the old way stay?"' });
  await other.fill("Two weeks");
  expect(await radio(/For a month/).isChecked()).toBe(false);
  await other.fill("");
  expect(await radio(/For a month/).isChecked()).toBe(true);
  await other.fill("Two weeks");
  await press("Decide all 2 like this");
  await own().getByText("1. The day of the payment 2. Two weeks").waitFor();
  await own().locator("blockquote").getByText("2. How long does the old way stay?").waitFor();
  await expect.poll(() => card().count()).toBe(0);
});

test("the browser tells the user of a question", { tags: ["ASK-4", "AUTO-9"] }, async () => {
  addExpert("stock", "Stock");
  const calls = [ask, inquire("Instructions for stock", DAY)];
  await restartWith({ words: ["I ask Stock"], calls });
  const { told, clickLast } = await watchNotifications();
  await open();
  await page.evaluate(() => Notification.requestPermission());
  await tab("Usage").click();
  await person("Stock").waitFor();
  // Sent from elsewhere, so that the user is on this page before the question comes.
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Count the stock", model: FIRST });
  await expect.poll(told).toEqual(["Count: Needs you · Which day counts?"]);
  await clickLast();
  await card().waitFor();
});

test("the user takes rows from a table", { tags: ["ASK-1"] }, async () => {
  await begin(ask, inquire("Instructions for stock", SHELVES));
  const box = (name: string) => card().getByRole("checkbox", { name });
  await expect.poll(() => box("West").isChecked()).toBe(true);
  await box("Cellar").click();
  await card().getByRole("button", { name: "Take 2" }).waitFor();
  await box("West").click();
  await box("Cellar").click();
  await card().getByRole("button", { name: "Take none" }).waitFor();
  // The keyboard gets there, too. The grid itself takes the clicks on its cells.
  await card().getByRole("gridcell", { name: "9" }).click({ force: true });
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Space");
  await page.keyboard.press("Space");
  await expect.poll(() => box("East").isChecked()).toBe(true);
  await card().getByRole("textbox").fill("All of them");
  await card().getByRole("button", { name: "Send this answer" }).waitFor();
  await card().getByRole("textbox").fill("");
  await press("Take 1");
  await own().getByText("East").waitFor();
});

test("the user asks back, or closes the question", { tags: ["ASK-3", "ASK-4", "ASK-7"] }, async () => {
  await begin(ask, inquire("Instructions for stock", DAY));
  await press("Ask before deciding");
  await page.getByText("Goes straight to Stock.").waitFor();
  expect(await message().evaluate((element) => element === document.activeElement)).toBe(true);
  await page.keyboard.type("Who else does so?");
  await page.keyboard.press("Enter");
  await page.getByText("has an answer for you.").waitFor();
  await card().waitFor();
  // What comes later stands below it.
  const lines = page.locator(".inquiry, .message.user, .line:not(:has(.inquiry))");
  const order = async () => (await lines.allTextContents()).slice(-3).map((text) => text.replace(/^Stock(Reply)?/, ""));
  expect(await order()).toEqual([
    expect.stringMatching(/^Which day counts\?/),
    "Which day counts?Who else does so?",
    expect.stringContaining("has an answer for you."),
  ]);

  await card().getByRole("link", { name: "See the work of this expert" }).click();
  await pane().getByRole("heading", { name: "Count", exact: true }).waitFor();
  // Beside the conversation, the question stands only with the request.
  await expect.poll(() => card().count()).toBe(1);
  expect(await card().getByRole("link").count()).toBe(0);
  await press("Close without an answer");
  await expect.poll(() => card().count()).toBe(0);
});

test("a reply to an expert is there only once when the answer arrives", { tags: ["ASK-6"] }, async () => {
  const conclusion = { by: "Instructions for stock", name: "finish_request", args: { conclusion: "16" } };
  await begin(ask, conclusion);
  await page.getByText("is finished.").waitFor();
  await settle();
  // The screen hears of the answer before it loads the list again. Here, the list stays as it is until then.
  const chats = await get<ChatSummary[]>("/api/chats");
  const { request } = chats.find(({ request }) => request)!;
  const sent = [{ text: "And the rest?" }];
  request!.replies = { chatId: request!.askedBy!.chatId, sent, at: new Date().toISOString() };
  await page.route("**/api/chats?q=", (route) => route.fulfill({ json: chats }));
  await own().getByText("And the rest?").waitFor();
  await page.getByText("is finished.").hover();
  await page.getByRole("button", { name: "Reply to Stock" }).click();
  await message().fill("And the rest?");
  await message().press("Enter");
  await page.getByText("has an answer for you.").waitFor();
  expect(await page.locator(".message.user", { hasText: "And the rest?" }).count()).toBe(1);
});

test("the user replies to an answer, or to a part of it", { tags: ["ASK-5", "ASK-6", "SCREEN-14"] }, async () => {
  const conclusion = { by: "Instructions for stock", name: "finish_request", args: { conclusion: "16" } };
  await begin(ask, conclusion);
  await page.getByText("is finished.").waitFor();
  await settle();
  await page.getByText("is finished.").hover();
  await page.getByRole("button", { name: "Reply to Stock" }).click();
  await page.getByText("Goes straight to Stock.").waitFor();
  await person("tsukibito").click();
  await page.getByText("Goes straight to Stock.").waitFor({ state: "detached" });
  await page.goBack();
  await page.getByText("Goes straight to Stock.").waitFor();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(await page.getByText("Goes straight to Stock.").count()).toBe(0);

  await page.locator(".line", { hasText: "is finished." }).locator("strong").dblclick({ position: { x: 4, y: 8 } });
  await page.getByRole("button", { name: "Quote and reply" }).click();
  await message().fill("And the rest?");
  await message().press("Enter");
  await page.getByText("has an answer for you.").waitFor();
  expect(await own().textContent()).toMatch(/^(It|is)And the rest\?$/);

  await page.locator(".line", { hasText: "has an answer for you." }).hover();
  await page.getByRole("button", { name: "Reply to Stock" }).last().click();
  await page.getByRole("button", { name: "Send it to tsukibito" }).click();
  await page.getByText("Goes to tsukibito").waitFor();
  await message().fill("Tell the shop");
  await readyToSend();
  await message().press("Enter");
  await own().getByText("Tell the shop").waitFor();
  expect(await own().locator("blockquote").textContent()).toBe("StockIt is 16 boxes");
});

test("a reply that the user has begun stays when the one before arrives", { tags: ["ASK-5"] }, async () => {
  const conclusion = { by: "Instructions for stock", name: "finish_request", args: { conclusion: "16" } };
  await begin(ask, conclusion);
  await page.getByText("is finished.").waitFor();
  await settle();
  const arrives = Promise.withResolvers<void>();
  await page.route("**/replies", async (route) => {
    await arrives.promise;
    await route.continue();
  });
  const begins = async () => {
    await page.getByText("is finished.").hover();
    await page.getByRole("button", { name: "Reply to Stock" }).first().click();
  };
  await begins();
  await message().fill("And the rest?");
  await message().press("Enter");
  await begins();
  await page.getByRole("button", { name: "Send it to tsukibito" }).click();
  arrives.resolve();
  await page.getByText("has an answer for you.").waitFor();
  await message().fill("Tell the shop");
  await readyToSend();
  expect(await page.getByText("Goes to tsukibito").count()).toBe(1);
});
