import { afterEach, expect, test, vi } from "vitest";
import type { ChatSummary } from "../shared/chat.ts";
import { addDays, localDay, mondayOf } from "../shared/days.ts";
import type { TaskDraft, TaskView } from "../shared/tasks.ts";
import { message, open, page, readyToSend, reply, tab, watchNotifications } from "./browser.ts";
import { ALLOWED } from "./fake-azure.ts";
import { addExpert } from "./folders.ts";
import { azure, changeSetting, createChat, FIRST, get, post, restartWith, settle, watchUntil } from "./harness.ts";

// What tsukibito tells at the beginning of a day, on the screen. It is Monday of the next week there.

afterEach(() => vi.useRealTimers());

const MONDAY = addDays(mondayOf(localDay(new Date())), 7);
const TUESDAY = addDays(MONDAY, 1);
const DAY = {
  question: "Which day counts?",
  options: [
    { label: "The day of the trade", effect: "Two places change", recommended: true },
    { label: "The day of the payment", effect: "One does" },
  ],
  reason: "The others do so already.",
};

const main = () => page.getByRole("main");
const brief = () => main().locator(".line", { hasText: "Put together without a model" }).last();
const labels = () => brief().locator(".label").allTextContents();
const plan = () => page.getByRole("complementary", { name: "Plan" });
const button = (name: string) => page.getByRole("button", { name, exact: true });
const tasks = async () => (await get<TaskView>("/api/tasks")).tasks;

/** Has the app and the screen be at that time. */
async function setClock(day: string, time: string): Promise<void> {
  const now = new Date(`${day}T${time}:00`).getTime();
  vi.useFakeTimers({ toFake: ["Date"], now });
  await page.clock.setFixedTime(now);
}

async function add(title: string, more: Partial<TaskDraft> = {}): Promise<string> {
  const nothing = { asker: "", due: null, dueTime: null, start: null, day: null, project: null };
  const draft = { title, minutes: 60, source: "", ...nothing, ...more };
  return (await (await post("/api/tasks", draft)).json()).id;
}

/** Has an expert work on something, until it has ended or asks. */
async function request(text: string): Promise<string> {
  const id = await createChat({ expert: "stock" });
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  await watchUntil(id, ({ running, messages }) => !running && messages.at(-1)?.role === "assistant");
  await settle();
  return id;
}

test("the day begins with what needs the user, and they answer right there", { tags: ["BRIEF-1", "BRIEF-2", "BRIEF-3", "REQ-5"] }, async () => {
  addExpert("stock", "Stock");
  const finish = { name: "finish_request", args: { conclusion: "12 pears", reply: "Hi Kim, 12 pears." } };
  await restartWith({
    words: ["Noted"],
    calls: [
      { by: "Move the stock", name: "ask_for_decision", args: { questions: [DAY] } },
      { by: "Count the pears", ...finish },
    ],
  });
  await setClock(MONDAY, "08:45");
  await request("Move the stock");
  const count = await add("Count the pears", { asker: "Kim", due: MONDAY });
  await post(`/api/tasks/${count}/help`, { expert: "stock", starts: false });
  const isDone = async () => (await get<ChatSummary[]>("/api/chats")).some(({ request }) => request?.state === "done");
  await expect.poll(isDone).toBe(true);
  const before = azure.requests.length;

  await open();
  await brief().getByText("Good morning. 1 thing needs your decision. Everything can be done in time.").waitFor();
  await brief().getByText("08:45 · Put together without a model").waitFor();
  // The SDK takes the time from the computer, so the request had begun in the week before.
  await expect.poll(labels).toEqual(["For you to decide", "Last week", "Done while you were away", "Today"]);
  const card = brief().getByRole("region", { name: "Decision" });
  await card.getByRole("heading", { name: "Which day counts?" }).waitFor();
  await brief().getByRole("listitem").filter({ hasText: "12 pears" }).getByRole("link", { name: "Message to Kim" }).waitFor();
  await brief().getByText("1 task, done by 09:15 if all goes to plan.").waitFor();
  expect(azure.requests).toHaveLength(before);

  await message().fill("Good morning");
  await readyToSend();
  await message().press("Enter");
  await reply().waitFor();
  // It is in the conversation now, and the question can still be answered there.
  await page.reload();
  await brief().getByText("1 thing needs your decision").waitFor();
  await expect.poll(() => main().locator(".line, .message.user").evaluateAll((all) => all.map(({ className }) => className))).toEqual(["line", "message user", "line"]);
  await card.waitFor();
  expect(await page.getByRole("region", { name: "Decision" }).count()).toBe(1);
  await card.getByRole("button", { name: "The day of the trade" }).click();
  await expect.poll(() => page.getByRole("region", { name: "Decision" }).count()).toBe(0);
  await brief().getByText("1 thing needs your decision").waitFor();
  const answered = JSON.stringify(azure.requests.map(({ body }) => body));
  expect(answered).toContain("The day of the trade");

  await brief().getByRole("link", { name: "Message to Kim" }).click();
  await expect.poll(() => page.getByLabel("Message to Kim").inputValue()).toBe("Hi Kim, 12 pears.");
});

test("what was asked on another day is asked only in the brief", { tags: ["BRIEF-3", "CHAT-17"] }, async () => {
  addExpert("stock", "Stock");
  const ask = { expert: "stock", title: "Move", message: "Move the stock" };
  await restartWith({
    words: ["Noted"],
    calls: [
      { by: "ask_expert", name: "ask_expert", args: ask },
      { by: "Instructions for stock", name: "ask_for_decision", args: { questions: [DAY] } },
    ],
  });
  await setClock(addDays(MONDAY, -3), "16:00");
  const friday = await createChat({ ongoing: true });
  await post(`/api/chats/${friday}/messages`, { text: "Please move it", model: FIRST });
  const isAsked = async () => (await get<ChatSummary[]>("/api/chats")).some(({ inquiry }) => inquiry);
  await expect.poll(isAsked).toBe(true);
  await settle();

  await setClock(MONDAY, "08:45");
  const cards = page.getByRole("region", { name: "Decision" });
  await open();
  await brief().getByRole("region", { name: "Decision" }).waitFor();
  expect(await cards.count()).toBe(1);
  await message().fill("Good morning");
  await readyToSend();
  await message().press("Enter");
  await main().getByText("Good morning", { exact: true }).waitFor();
  await brief().getByRole("region", { name: "Decision" }).waitFor();
  expect(await cards.count()).toBe(1);
});

test("one press puts off what makes room for the rest", { tags: ["BRIEF-4", "BRIEF-5", "TASK-16"] }, async () => {
  await setClock(MONDAY, "08:45");
  await add("Write the report", { asker: "Sato", due: MONDAY, minutes: 360 });
  const slides = await add("Draw the slides", { due: MONDAY, minutes: 120 });
  await open();
  await brief().getByText("Nothing needs your decision now. 1 h 30 min is missing by today.").waitFor();
  await expect.poll(labels).toEqual(["Time that is missing", "Today"]);
  await brief().getByText('If "Draw the slides" (2 h) waits until tomorrow, everything else can be done in time.').waitFor();
  const days = async () => (await plan().getByRole("heading", { level: 2 }).allTextContents()).map((text) => text.trim());
  await expect.poll(days).toEqual(["Plan", "today 1 h 30 min is missing by today.", "tomorrow"]);
  await plan().getByRole("link", { name: "Write the report" }).first().waitFor();

  await button("Put it off until tomorrow").click();
  await brief().getByText("Everything can be done in time.").waitFor();
  expect((await tasks()).find(({ id }) => id === slides)).toMatchObject({ day: TUESDAY, due: TUESDAY });
  await plan().locator("section").last().getByRole("link", { name: "Draw the slides" }).waitFor();
  await button("Undo").click();
  await brief().getByText("1 h 30 min is missing by today.").waitFor();
  expect((await tasks()).find(({ id }) => id === slides)).toMatchObject({ day: null, due: MONDAY });

  // What is overdue counts as due today.
  await add("Order boxes", { due: addDays(MONDAY, -4), minutes: 30 });
  await page.reload();
  await brief().getByRole("listitem").filter({ hasText: "Order boxes" }).getByText("was due").waitFor();
  await page.getByRole("button", { name: "Side pane" }).click();
  await expect.poll(() => plan().count()).toBe(0);
});

test("the plan makes room for what else stands beside the conversation", { tags: ["BRIEF-5"] }, async () => {
  const calls = [{ name: "web_fetch", args: { url: "https://wiki.invalid/pears" } }];
  await restartWith({ words: ["ok"], calls, judge: () => ALLOWED }, { permissions: { mode: "auto" } });
  await add("Write the report", { due: localDay(new Date()), minutes: 30 });
  await open();
  await message().fill("Look up the pears");
  await readyToSend();
  await message().press("Enter");
  await reply().waitFor();
  await plan().waitFor();
  await button("Automatic mode").click();
  const checks = page.getByRole("complementary", { name: "Checked automatically" });
  await checks.waitFor();
  await plan().waitFor({ state: "hidden" });
  await checks.getByRole("button", { name: "Close" }).click();
  await plan().waitFor();
});

test("a notification says on working days that the brief is there", { tags: ["BRIEF-6", "BRIEF-7"] }, async () => {
  await page.addInitScript(() => sessionStorage.setItem("permission", "granted"));
  const { told, clickLast } = await watchNotifications();
  const lastDay = () => page.evaluate(() => localStorage.getItem("briefed"));
  await changeSetting(["brief", "time"], "09:15");
  await add("Write the report", { due: MONDAY });
  await page.clock.install({ time: new Date(`${addDays(MONDAY, -1)}T09:00:00`) });
  await open();
  await tab("Tasks").click();
  await page.getByRole("heading", { name: "Monday" }).or(page.getByText("Write the report")).first().waitFor();

  // Nothing comes on Sunday, or too early.
  await page.clock.fastForward("01:00:00");
  expect(await told()).toEqual([]);
  await page.clock.fastForward("23:14:00");
  expect(await told()).toEqual([]);
  await page.clock.fastForward("01:00");
  await expect.poll(told).toEqual(["tsukibito: Good morning. Nothing needs your decision now. Everything can be done in time."]);
  await page.clock.fastForward("01:00:00");
  await clickLast();
  await brief().waitFor();

  // Whoever is looking at it needs none.
  await page.clock.fastForward("23:00:00");
  await expect.poll(lastDay).toBe(TUESDAY);
  await tab("Tasks").click();
  // It doesn't have to come at all.
  expect(await told()).toHaveLength(1);
  await changeSetting(["brief", "notify"], false);
  await page.reload();
  await page.getByText("Write the report").first().waitFor();
  await page.clock.fastForward("24:00:00");
  await page.clock.fastForward("01:00");
  expect(await lastDay()).toBe(TUESDAY);
  expect(await told()).toEqual([]);
});

test("the settings say what the brief is about", { tags: ["BRIEF-7"] }, async () => {
  await setClock(MONDAY, "08:45");
  await add("Write the report", { due: MONDAY, minutes: 600 });
  await open();
  await expect.poll(labels).toEqual(["Time that is missing", "Today"]);
  await brief().getByRole("link", { name: "Customize" }).click();
  const time = page.getByRole("checkbox", { name: "Time that is missing" });
  await time.click();
  await expect.poll(() => time.isChecked()).toBe(false);
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect.poll(labels).toEqual(["Today"]);
  expect(await brief().getByText("is missing").count()).toBe(0);
});
