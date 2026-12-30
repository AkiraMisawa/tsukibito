import { afterEach, expect, test, vi } from "vitest";
import type { ChatSummary } from "../shared/chat.ts";
import { addDays, localDay } from "../shared/days.ts";
import { belowView, message, open, page, person, readyToSend, reply, tab } from "./browser.ts";
import { createChat, FIRST, get, post, restartWith, settle, watchUntil } from "./harness.ts";

// The conversation with tsukibito that goes on from day to day, on the screen.

afterEach(() => vi.useRealTimers());

const main = () => page.getByRole("main");
const lines = () => main().locator(".part-line").allTextContents();
const earlier = () => main().getByRole("button", { name: "Show earlier" });
const today = localDay(new Date());
const nameDay = (days: number) =>
  new Date(`${addDays(today, days)}T12:00:00`).toLocaleDateString("en", { month: "short", day: "numeric", weekday: "short" });

/** Has the app and the screen be so many days later. */
async function pass(days: number, time = "09:00"): Promise<void> {
  const now = new Date(`${addDays(today, days)}T${time}:00`).getTime();
  vi.useFakeTimers({ toFake: ["Date"], now });
  await page.clock.setFixedTime(now);
}

/** What was said on the days before the screen opens, by day */
async function said(days: (string | string[])[]): Promise<string[]> {
  const ids = [];
  for (const [index, texts] of days.entries()) {
    await pass(index);
    const id = await createChat({ ongoing: true });
    ids.push(id);
    for (const text of [texts].flat()) {
      await post(`/api/chats/${id}/messages`, { text, model: FIRST });
      await watchUntil(id, ({ running, messages }) => !running && messages.at(-1)?.role === "assistant");
      await settle();
    }
  }
  return ids;
}

async function say(text: string): Promise<void> {
  await message().fill(text);
  await readyToSend();
  await message().press("Enter");
}

test("the app opens where the conversation has ended", { tags: ["CHAT-15", "CHAT-16"] }, async () => {
  await restartWith({ words: ["Noted."] });
  await pass(0);
  await open();
  await main().getByText("Nothing needs your decision now").waitFor();
  await say("The limit is 40 boxes");
  await reply().waitFor();
  await page.reload();
  await main().getByText("The limit is 40 boxes").waitFor();
  expect(new URL(page.url()).hash).toBe("");
  await expect.poll(lines).toEqual([nameDay(0)]);
  await message().fill("Good mor");

  // The day ends while the page is open. What isn't sent yet stays.
  await pass(1);
  await expect.poll(lines).toEqual([nameDay(0), nameDay(1)]);
  await main().getByText("The limit is 40 boxes").waitFor();
  await main().getByText("Nothing needs your decision now").nth(1).waitFor();
  expect(await message().inputValue()).toBe("Good mor");
  await say("Good morning");
  await expect.poll(() => reply().count()).toBe(2);
  await expect.poll(lines).toEqual([nameDay(0), nameDay(1)]);
  await expect.poll(async () => (await get<ChatSummary[]>("/api/chats")).length).toBe(2);
});

test("a pause changes nothing on the screen", { tags: ["CHAT-20"] }, async () => {
  await restartWith({ words: ["Noted."], tokens: 30_000 });
  const [before, first] = await said(["The day before", "The limit is 40 boxes"]);
  await pass(1, "10:00");
  await open();
  const texts = ["The day before", "The limit is 40 boxes", "And now?"];
  const expectAll = async () => {
    for (const text of texts) await main().getByText(text, { exact: true }).waitFor();
    await expect.poll(() => reply().count()).toBe(texts.length);
    await expect.poll(lines).toEqual([nameDay(0), nameDay(1)]);
    expect(new URL(page.url()).hash).toBe("");
    expect(await earlier().count()).toBe(0);
  };
  const ids = async () => (await get<ChatSummary[]>("/api/chats")).map(({ id }) => id);
  const last = main().getByText(texts[1]!);
  await last.evaluate((element) => element.setAttribute("title", "still there"));
  await say(texts[2]!);
  await expectAll();
  // Nothing was drawn anew.
  expect(await last.getAttribute("title")).toBe("still there");
  await expect.poll(ids).toEqual([expect.any(String), first, before]);
  await page.reload();
  await expectAll();
  texts.push("Thanks");
  await say("Thanks");
  await expectAll();
  await expect.poll(ids).toHaveLength(3);

  // It is the same where a search has led to.
  const [second] = await ids();
  await page.goto(new URL(`#${second}`, page.url()).href);
  await main().getByText("Thanks").waitFor();
  await pass(1, "11:00");
  texts.push("One more");
  await say("One more");
  await expectAll();
  await expect.poll(ids).toHaveLength(4);
});

test("a message that is written while the app opens goes on where the conversation is", { tags: ["CHAT-15"] }, async () => {
  await restartWith({ words: ["Noted."] });
  await pass(0);
  const [id] = await said(["The limit is 40 boxes"]);
  const list = Promise.withResolvers<void>();
  await page.route("**/api/chats?q=", async (route) => {
    await list.promise;
    await route.continue();
  });
  const models = page.waitForResponse("**/api/models");
  await open();
  await models;
  await message().fill("And for pears?");
  await message().press("Enter");
  // The app doesn't know yet what needs the user either.
  expect(await main().textContent()).toBe("");

  list.resolve();
  await main().getByText("The limit is 40 boxes").waitFor();
  expect(await message().inputValue()).toBe("And for pears?");
  await readyToSend();
  await page.keyboard.press("Enter");
  await expect.poll(() => reply().count()).toBe(2);
  const chats = await get<ChatSummary[]>("/api/chats");
  expect(chats.map((chat) => chat.id)).toEqual([id]);
});

test("the end of the day before is there at once on the next day", { tags: ["CHAT-15"] }, async () => {
  await restartWith({ words: ["Noted."] });
  await said(["The limit is 40 boxes"]);
  await pass(1);
  const part = Promise.withResolvers<void>();
  await page.route("**/api/chats/*/part", async (route) => {
    await part.promise;
    await route.continue();
  });
  const asked = page.waitForRequest("**/api/chats/*/part");
  await open();
  await asked;
  expect(await main().textContent()).toBe("");
  part.resolve();
  await main().getByText("The limit is 40 boxes").waitFor();
  // Each day has a brief of its own.
  await main().getByText("Nothing needs your decision now").nth(1).waitFor();
});

test("the keys bring back what was written on the days before", { tags: ["CHAT-14", "CHAT-15"] }, async () => {
  await said([["One", "Two"], ["Three", "Four"], "Five", "Six"]);
  await open();
  await main().getByText("Six").waitFor();
  const step = async (key: string, text: string) => {
    await message().press(key);
    await expect.poll(() => message().inputValue()).toBe(text);
  };
  const texts = ["Six", "Five", "Four", "Three", "Two", "One"];
  for (const text of [...texts, "One"]) await step("ArrowUp", text);
  // It comes only once, also when it is on the screen by then.
  await earlier().click();
  await expect.poll(lines).toHaveLength(3);
  for (const text of [...texts.toReversed().slice(1), ""]) await step("ArrowDown", text);
  for (const text of [...texts, "One"]) await step("ArrowUp", text);
});

test("the days before come one at a time", { tags: ["CHAT-15"] }, async () => {
  await restartWith({ words: ["Noted. ", "All of it. ".repeat(400)] });
  await said(["First day", "Second day", "Third day", "Fourth day"]);
  await open();
  await main().getByText("Fourth day").waitFor();
  await expect.poll(lines).toEqual([nameDay(2), nameDay(3)]);
  await expect.poll(belowView).toBeLessThan(2);
  await earlier().scrollIntoViewIfNeeded();
  const top = () => main().getByText("Third day").evaluate((element) => element.getBoundingClientRect().top);
  const before = await top();
  await earlier().click();
  await expect.poll(lines).toEqual([nameDay(1), nameDay(2), nameDay(3)]);
  // What the user was reading stays where it was.
  expect(Math.abs((await top()) - before)).toBeLessThan(2);
  await earlier().click();
  await main().getByText("First day").waitFor();
  await expect.poll(() => earlier().count()).toBe(0);

  // The fifth day begins below the fourth one.
  await pass(4);
  await page.reload();
  await expect.poll(lines).toEqual([nameDay(3), nameDay(4)]);
  await earlier().click();
  await expect.poll(lines).toEqual([nameDay(2), nameDay(3), nameDay(4)]);
});

test("another topic begins below a line", { tags: ["CHAT-17"] }, async () => {
  await restartWith({ words: ["Noted."] });
  await said(["The limit is 40 boxes"]);
  await open();
  await main().getByText("The limit is 40 boxes").waitFor();
  await message().fill("Something else");
  await page.getByRole("link", { name: "New topic" }).click();
  await main().getByText("tsukibito no longer reads what is above").waitFor();
  expect(await message().inputValue()).toBe("Something else");
  await say("Something else");
  await expect.poll(() => reply().count()).toBe(2);
  await expect.poll(lines).toEqual([nameDay(0), "New topic"]);
  expect(new URL(page.url()).hash).toBe("");
});

test("an earlier day leads to where the conversation is now", { tags: ["CHAT-15", "CHAT-19"] }, async () => {
  await restartWith({ words: ["Noted."] });
  await said(["The limit is 40 boxes", "Good morning"]);
  await open();
  await main().getByText("Good morning", { exact: true }).waitFor();
  await tab("All requests").click();
  await page.getByRole("searchbox").fill("40 boxes");
  await page.getByRole("gridcell", { name: /40 boxes/ }).first().click();
  await page.getByText("The conversation has gone on since.").waitFor();
  await expect.poll(lines).toEqual([nameDay(0)]);
  expect(await message().count()).toBe(0);
  await page.getByRole("contentinfo").getByRole("link", { name: "Go to where it is now" }).click();
  await main().getByText("Good morning", { exact: true }).waitFor();
  await message().waitFor();

  // Without today, the conversation ends with the day before.
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByText("This deletes only this day or topic").waitFor();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect.poll(() => main().getByText("Good morning", { exact: true }).count()).toBe(0);
  await main().getByText("The limit is 40 boxes").waitFor();
  await expect.poll(lines).toEqual([nameDay(0), nameDay(1)]);
  await person("tsukibito").click();
  await message().waitFor();
});
