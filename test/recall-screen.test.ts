import type { Locator } from "playwright-core";
import { expect, test } from "vitest";
import { message, open, page, person, posts, readyToSend, reply, send, talkTo } from "./browser.ts";
import { addExpert } from "./folders.ts";
import { createChat, FIRST, post, restartWith, settle } from "./harness.ts";
import { JAPANESE_TYPED } from "./multilingual.ts";

// Bringing back earlier messages with the keys up and down

const press = (key: string) => page.keyboard.press(key);
const expectText = (text: string, field: Locator = message()) => expect.poll(() => field.inputValue()).toBe(text);
const cursor = () => message().evaluate((area: HTMLTextAreaElement) => area.selectionStart);

/** From then on, the page knows the conversations. */
const expectList = () => person("Stock").first().waitFor();

/** Goes a step and waits for what it brings. */
async function step(key: "ArrowUp" | "ArrowDown", text: string): Promise<void> {
  await press(key);
  await expectText(text);
}

/** Has a conversation before the user opens the app. */
async function talkBefore(texts: string[], options: object = {}): Promise<string> {
  const id = await createChat(options);
  for (const text of texts) {
    await post(`/api/chats/${id}/messages`, { text, model: FIRST });
    await settle();
  }
  return id;
}

test("up and down go through what was written, and back to what was being written", { tags: ["CHAT-14"] }, async () => {
  addExpert("stock", "Stock");
  await open();
  for (const [index, text] of ["Count the pears", "Go on", "Go on", "Count the plums"].entries()) {
    await send(text);
    await expect.poll(() => reply().count()).toBe(index + 1);
  }
  await message().fill("And the");
  await step("ArrowUp", "Count the plums");
  await step("ArrowUp", "Go on");
  await step("ArrowUp", "Count the pears");
  // There is nothing before it, so the key moves the cursor.
  await step("ArrowUp", "Count the pears");
  await step("ArrowDown", "Go on");
  await step("ArrowDown", "Count the plums");
  // It is still there after a reload.
  await page.reload();
  await reply().nth(3).waitFor();
  await expectList();
  await expectText("Count the plums");
  await message().focus();
  await step("ArrowDown", "And the");
  await step("ArrowDown", "And the");

  // What was changed is a new text.
  await step("ArrowUp", "Count the plums");
  await page.keyboard.type(" again");
  await step("ArrowUp", "Count the plums");
  await step("ArrowDown", "Count the plums again");
  await readyToSend();
  await press("Enter");
  await expect.poll(() => reply().count()).toBe(5);
  await expectText("");
  await step("ArrowUp", "Count the plums again");
  await step("ArrowDown", "");
});

test("earlier conversations of the same kind come next", { tags: ["CHAT-14"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  const project = (await (await post("/api/projects", { name: "Move the stock" })).json()).id;
  await talkBefore(["Count the pears", "Count the plums"], { expert: "stock" });
  await talkBefore(["How many were sold?"], { expert: "sales" });
  await talkBefore(["What comes first?", "And then?"], { project });
  await talkBefore(["Tidy up"]);
  await talkBefore(["Count the apples"], { expert: "stock" });
  await open();

  // The name in the list leads to the last conversation, which goes on.
  await page.evaluate(() => void (location.hash = "expert/stock"));
  await page.locator("main:has(p.when) .name", { hasText: "Stock" }).waitFor();
  await expectList();
  await message().fill("And the");
  // Quicker than anything can load
  for (let steps = 0; steps < 3; steps++) await press("ArrowUp");
  await expectText("Count the pears");
  await step("ArrowUp", "Count the pears");
  await page.reload();
  await expectList();
  // Now nothing is loaded that lies between.
  await expectText("Count the pears");
  await message().focus();
  await step("ArrowDown", "Count the plums");
  await step("ArrowDown", "Count the apples");
  await step("ArrowDown", "And the");

  await talkTo("tsukibito");
  await message().focus();
  await step("ArrowUp", "Tidy up");
  await step("ArrowUp", "Tidy up");

  await page.evaluate((id) => void (location.hash = `project/${id}/new`), project);
  await page.getByText("What comes first for").waitFor();
  await message().focus();
  await step("ArrowUp", "And then?");
  await step("ArrowUp", "What comes first?");
  await step("ArrowUp", "What comes first?");
});

test("only what the user has written comes back, not what tsukibito has asked an expert", { tags: ["CHAT-14"] }, async () => {
  addExpert("stock", "Stock");
  const args = { expert: "stock", title: "Missing pears", message: "Find out why pears are missing" };
  await restartWith({ words: ["Sold"], calls: [{ by: "Like the manager of an entertainer", name: "ask_expert", args }] });
  await post("/api/projects", { name: "Move the stock" });
  await open();
  await person("Move the stock").click();
  await page.getByText("What comes first for").waitFor();
  await send("Where are the pears?");
  await posts().getByRole("link", { name: "Missing pears" }).first().click();
  const thread = page.getByRole("complementary", { name: "Threads, tasks and files" });
  const field = thread.getByRole("textbox", { name: "Message" });
  await thread.getByText(args.message).waitFor();
  await field.focus();
  await press("ArrowUp");
  await expectText("Where are the pears?", field);
  await press("ArrowUp");
  await expectText("Where are the pears?", field);

  await field.fill("Look again");
  await field.press("Enter");
  await thread.locator(".message.user", { hasText: "Look again" }).waitFor();
  await expectText("", field);
  await press("ArrowUp");
  await expectText("Look again", field);
  await press("ArrowUp");
  await expectText("Where are the pears?", field);
});

test("the keys move the cursor within the rows of a text", { tags: ["CHAT-14"] }, async () => {
  addExpert("stock", "Stock");
  // Without a line break, but too long for one row
  const long = "Count the pears in the first row and in the second one. ".repeat(6).trim();
  await talkBefore(["One", `${long}\nTwo`, long]);
  await open();
  await expectList();
  await message().focus();
  await step("ArrowUp", long);
  // From the top, the same key goes on to the next one.
  expect(await cursor()).toBe(0);
  await press("ArrowDown");
  await expectText(long);
  const secondRow = await cursor();
  expect(secondRow).toBeGreaterThan(0);
  await press("ArrowUp");
  await expectText(long);
  expect(await cursor()).toBe(0);
  await step("ArrowUp", `${long}\nTwo`);
  await step("ArrowUp", "One");
  expect(await cursor()).toBe("One".length);
  await step("ArrowDown", `${long}\nTwo`);
  expect(await cursor()).toBe(`${long}\nTwo`.length);
  // One row up is still within the text.
  await press("ArrowUp");
  expect(await message().inputValue()).toBe(`${long}\nTwo`);
  expect(await cursor()).toBeLessThan(long.length + 1);

  // Neither with Shift, which marks text, nor while an input method offers something
  await message().fill("One more");
  await press("Shift+ArrowUp");
  expect(await message().inputValue()).toBe("One more");
  await message().fill("");
  const ime = await page.context().newCDPSession(page);
  await ime.send("Input.imeSetComposition", { text: JAPANESE_TYPED, selectionStart: 3, selectionEnd: 3 });
  await ime.send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: "ArrowUp",
    code: "ArrowUp",
    windowsVirtualKeyCode: 229,
  });
  await expectText(JAPANESE_TYPED);
});
