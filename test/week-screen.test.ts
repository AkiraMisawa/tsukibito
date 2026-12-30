import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { addDays, localDay, mondayOf, toDate } from "../shared/days.ts";
import type { TaskDraft } from "../shared/tasks.ts";
import type { Triggers } from "../shared/triggers.ts";
import type { Week } from "../shared/week.ts";
import { cells, open, page, paste, tab } from "./browser.ts";
import { addExpert } from "./folders.ts";
import { azure, changeSetting, createChat, FIRST, get, patch, post, put, restartWith, settle, watchUntil } from "./harness.ts";

// The look back over a week on the screen. The app is in this week first, because the SDKs take the time
// of a message from the computer, and then goes on to the next one.

afterEach(() => vi.useRealTimers());

const TODAY = localDay(new Date());
const MONDAY = mondayOf(TODAY);
const NEXT_MONDAY = addDays(MONDAY, 7);
const SPEC = { question: "Which day counts?", options: [{ label: "Trade", effect: "", recommended: true }, { label: "Payment", effect: "" }], reason: "" };

const main = () => page.getByRole("main");
const region = (name: string | RegExp) => main().getByRole("region", { name });
const left = () => region(/^Left/).getByRole("listitem");
const ended = () => region(/^Done/);
const button = (name: string) => main().getByRole("button", { name, exact: true });
/** What the page says first */
const sum = (text: string) => main().getByText(text, { exact: true }).waitFor();
const nameDay = (day: string) => toDate(day).toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric" });
const shortDay = (day: string) => toDate(day).toLocaleDateString("en", { month: "short", day: "numeric" });

/** Has the app and the screen be at that time. */
async function setClock(day: string, time = "12:00"): Promise<void> {
  const now = new Date(`${day}T${time}:00`).getTime();
  vi.useFakeTimers({ toFake: ["Date"], now });
  await page.clock.setFixedTime(now);
}

async function add(title: string, more: Partial<TaskDraft> = {}): Promise<string> {
  const nothing = { asker: "", due: null, dueTime: null, start: null, day: null, project: null };
  return (await (await post("/api/tasks", { title, minutes: 60, source: "", ...nothing, ...more })).json()).id;
}

/** Has the expert work on something, until it has ended or asks. */
async function request(text: string, project?: string): Promise<string> {
  const id = await createChat({ expert: "stock", project });
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  await watchUntil(id, ({ running, messages }) => !running && messages.at(-1)?.role === "assistant");
  await settle();
  return id;
}

beforeEach(async () => {
  addExpert("stock", "Stock");
  await restartWith({
    words: ["Noted"],
    calls: [
      { by: "Move the stock", name: "ask_for_decision", args: { questions: [SPEC] } },
      { by: "Count the pears", name: "finish_request", args: { conclusion: "12 pears" } },
    ],
  });
  await setClock(TODAY);
});

test("the user looks back week by week", { tags: ["WEEK-1", "WEEK-2", "WEEK-3"] }, async () => {
  const project = (await (await post("/api/projects", { name: "Fruit" })).json()).id;
  const pears = await request("Count the pears", project);
  await request("Move the stock");
  await patch(`/api/tasks/${await add("Send the prices", { asker: "Kim" })}`, { done: true });
  const list = await add("Write the list", { asker: "Sato", due: addDays(TODAY, -1) });
  const before = azure.requests.length;

  await open();
  await tab("Look back").click();
  await sum("2 things have ended, and 2 are left.");
  await main().getByRole("heading", { name: "This week" }).waitFor();
  expect(await button("Week after").isDisabled()).toBe(true);
  await left().filter({ hasText: "Move the stock" }).getByText("Which day counts?").waitFor();
  await left().filter({ hasText: "Write the list" }).getByText(`It was due on ${nameDay(addDays(TODAY, -1))}.`).waitFor();
  const day = ended().getByRole("region", { name: nameDay(TODAY) });
  await day.getByRole("listitem").filter({ hasText: "Count the pears" }).getByText("12 pears").waitFor();
  await day.getByRole("listitem").filter({ hasText: "Send the prices" }).getByText("Asked by Kim").waitFor();

  await ended().getByRole("button", { name: "Project", exact: true }).click();
  await expect.poll(() => ended().getByRole("heading", { level: 3 }).allTextContents()).toEqual(["Fruit", "Without a project"]);
  await main().getByRole("combobox", { name: "Project" }).selectOption("Fruit");
  await sum("1 thing has ended, and nothing is left.");
  await main().getByText("Nothing is left.", { exact: true }).waitFor();
  await main().getByRole("combobox", { name: "Project" }).selectOption("All projects");

  await button("Week before").click();
  await main().getByRole("heading", { name: "Last week" }).waitFor();
  expect(new URL(page.url()).hash).toBe(`#week/${addDays(MONDAY, -7)}`);
  await button("Week after").click();
  await expect.poll(() => new URL(page.url()).hash).toBe("#week");

  // In the week after, it says what has become of what was left.
  await setClock(NEXT_MONDAY);
  await patch(`/api/tasks/${list}`, { done: true });
  await page.goto(`${page.url()}/${MONDAY}`);
  await page.reload();
  await sum("2 things ended, and 2 were left at the end.");
  await main().getByRole("heading", { name: "Last week" }).waitFor();
  await left().filter({ hasText: "Write the list" }).getByText(`It ended on ${nameDay(NEXT_MONDAY)}.`).waitFor();
  await left().filter({ hasText: "Move the stock" }).getByText("It is still open.").waitFor();
  expect(azure.requests).toHaveLength(before);

  await ended().getByRole("link", { name: "Count the pears" }).click();
  await expect.poll(() => page.url()).toContain(pears);
});

test("a week goes to others as a text", { tags: ["WEEK-7"] }, async () => {
  await request("Count the pears");
  await request("Move the stock");
  const [yesterday, due] = [addDays(TODAY, -1), shortDay(addDays(TODAY, -1))];
  await add("Write the list", { due: yesterday });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await open();
  await tab("Look back").click();
  await button("Copy for a report").click();
  const copied = region("Copy for a report");
  await copied.getByText("Copied. You can paste it now.").waitFor();
  const { html, text } = await paste();
  expect(text.split("\n")).toEqual([
    `${nameDay(MONDAY)} to ${nameDay(addDays(MONDAY, 6))}`,
    "",
    "Done (1)",
    `- Count the pears: 12 pears (${shortDay(TODAY)})`,
    "",
    "Left (2)",
    "- Move the stock (being clarified)",
    `- Write the list (was due ${due})`,
  ]);
  expect(html).toMatch(/<li\b/);
  expect(html).not.toContain("Which day counts?");
  await copied.getByRole("button", { name: "Close" }).click();
  await expect.poll(() => copied.count()).toBe(0);
});

test("automatic work is in a table by days, with why it stopped", { tags: ["WEEK-6"] }, async () => {
  // From Monday to Friday, whatever day it is today
  await setClock(NEXT_MONDAY);
  const draft = { expert: "stock", title: "Check the batch", message: "Count", maxTokens: 200_000, maxRunsPerDay: 5, enabled: true };
  await post("/api/triggers", { ...draft, when: { kind: "schedule", time: "07:00", days: [1, 2, 3, 4, 5] } });
  const [trigger] = (await get<Triggers>("/api/triggers")).triggers;
  await put(`/api/triggers/${trigger!.id}`, { ...draft, expert: "nobody", when: trigger!.when });
  for (const days of [0, 2]) {
    await setClock(addDays(NEXT_MONDAY, days));
    await post(`/api/triggers/${trigger!.id}/run`, {});
  }
  const { automatic } = await get<Week>(`/api/week?day=${NEXT_MONDAY}`);
  expect(automatic.map(({ runs }) => runs.length)).toEqual([2]);

  await open();
  await tab("Look back").click();
  await sum("Nothing has ended, and nothing is left. Automatic work ran 2 times, and 2 runs didn't get to the end.");
  const work = region(/^Automatic work/);
  await expect.poll(() => work.getByRole("columnheader").allTextContents()).toEqual(["Work", "When", "Mon", "Tue", "Wed", "Thu", "Fri"]);
  await expect.poll(cells).toEqual(["Check the batch", "Weekdays at 07:00", "", "", "", "", ""]);
  const marks = work.getByRole("gridcell");
  const stopped = () => marks.evaluateAll((all) => all.map((cell) => cell.querySelector("svg")?.getAttribute("aria-label") ?? null));
  await expect.poll(stopped).toEqual([null, null, "Didn't get to the end", null, "Didn't get to the end", null, null]);
  const reasons = work.getByRole("listitem");
  await expect.poll(() => reasons.locator("b").allTextContents()).toEqual(["Monday: Check the batch", "Wednesday: Check the batch"]);
  await reasons.first().getByText("nobody").waitFor();
});

test("the first brief of a week sums up the one before", { tags: ["BRIEF-8", "BRIEF-7"] }, async () => {
  await request("Count the pears");
  await add("Write the list", { due: addDays(TODAY, -1) });
  const brief = () => main().locator(".line", { hasText: "Put together without a model" }).last();
  await setClock(NEXT_MONDAY, "08:45");
  await open();
  await brief().getByText("1 thing ended, and 1 was left at the end.").waitFor();
  await brief().getByRole("link", { name: "Look back on last week" }).click();
  await main().getByRole("heading", { name: "Last week" }).waitFor();
  await ended().getByRole("link", { name: "Count the pears" }).waitFor();

  // Only once a week, and only if the user wants it.
  await setClock(addDays(NEXT_MONDAY, 1), "08:45");
  await open();
  await brief().getByText("Write the list").first().waitFor();
  expect(await brief().getByText("Last week", { exact: true }).count()).toBe(0);
  await setClock(NEXT_MONDAY, "08:45");
  await changeSetting(["brief", "parts"], ["decisions", "time"]);
  await page.reload();
  await brief().getByText("Write the list").first().waitFor();
  expect(await brief().getByText("Last week", { exact: true }).count()).toBe(0);
});
