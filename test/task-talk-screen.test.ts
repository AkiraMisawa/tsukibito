import { expect, test } from "vitest";
import { addDays, localDay, mondayOf } from "../shared/days.ts";
import type { TaskDraft, TaskView } from "../shared/tasks.ts";
import { message, open, page, readyToSend, tab } from "./browser.ts";
import { get, patch, post, restartWith } from "./harness.ts";

// The user talks with tsukibito about their tasks, on the screen. The browser shows Monday, 9:00, of
// the next week. The app plans from the real time on, so each task here has its day.

const [MONDAY, TUESDAY, WEDNESDAY, THURSDAY] = [0, 1, 2, 3].map((count) =>
  addDays(mondayOf(localDay(new Date())), 7 + count),
) as [string, string, string, string];
const nameDay = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("en", { month: "short", day: "numeric", weekday: "short" });

const main = () => page.getByRole("main");
const change = (title: string) => main().getByRole("listitem").filter({ hasText: title });
const undo = (title: string) => change(title).getByRole("button", { name: "Undo" });
const facts = (title: string) => change(title).locator(".facts > span").allTextContents();
const tasks = async () => (await get<TaskView>("/api/tasks")).tasks;
const task = async (title: string) => (await tasks()).find((task) => task.title === title);
const copied = async () =>
  (await page.evaluate(() => navigator.clipboard.readText())).replaceAll("\r\n", "\n");

async function add(title: string, more: Partial<TaskDraft> = {}): Promise<string> {
  const nothing = { asker: "", due: null, dueTime: null, start: null, day: null, project: null };
  const draft = { title, minutes: 60, source: "", ...nothing, ...more };
  return (await (await post("/api/tasks", draft)).json()).id;
}

/** The user writes something, and tsukibito makes these changes. */
async function say(text: string, changes: object[]): Promise<void> {
  await restartWith({ words: ["All right."], calls: [{ name: "manage_tasks", args: { changes } }] });
  await page.clock.setFixedTime(new Date(`${MONDAY}T09:00:00`));
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await open();
  await message().fill(text);
  await readyToSend();
  await message().press("Enter");
  await main().getByText("All right.").waitFor();
}

test("a task is put off by talk, with a message for whoever asked", { tags: ["TASK-26"] }, async () => {
  await add("Send the prices", { asker: "Kim", due: TUESDAY, dueTime: "15:00", day: TUESDAY });
  await say("The prices have to wait until Thursday", [{ task: "prices", day: THURSDAY }]);
  await change("Send the prices").getByText("Changed").waitFor();
  expect(await facts("Send the prices")).toEqual([
    `by tomorrow, 15:00 → by ${nameDay(THURSDAY)}`,
    `planned for tomorrow, 09:00 → planned for ${nameDay(THURSDAY)}, 09:00`,
  ]);
  expect(await task("Send the prices")).toMatchObject({ day: THURSDAY, due: THURSDAY, dueTime: null });
  await change("Send the prices").getByRole("button", { name: "Copy a message to ask Kim for more time" }).click();
  await expect.poll(copied).toContain("Kim");
  expect(await copied()).toContain("Send the prices");

  await undo("Send the prices").click();
  await change("Send the prices").getByText("Undone").waitFor();
  expect(await task("Send the prices")).toMatchObject({ day: TUESDAY, due: TUESDAY, dueTime: "15:00" });
  expect(await undo("Send the prices").count()).toBe(0);
  // A reload shows the same.
  await page.reload();
  await change("Send the prices").getByText("Undone").waitFor();
});

test("several tasks change at once, each with its own Undo", { tags: ["TASK-26"] }, async () => {
  await add("Count the pears", { asker: "Kim", day: TUESDAY });
  await add("Count the plums", { day: TUESDAY });
  await say("Pears are done, forget the plums, and Lee needs the table by Wednesday", [
    { task: "pears", done: true },
    { task: "plums", delete: true },
    { title: "Send the table", asker: "Lee", due: WEDNESDAY, day: WEDNESDAY, minutes: 30 },
  ]);
  await change("Count the pears").getByText("Done").waitFor();
  await change("Count the pears").getByRole("button", { name: "Copy a message to Kim" }).waitFor();
  await change("Count the plums").getByText("Deleted").waitFor();
  await change("Send the table").getByText("New task").waitFor();
  expect(await facts("Send the table")).toEqual([
    "Lee",
    `by ${nameDay(WEDNESDAY)}`,
    "30 min",
    `planned for ${nameDay(WEDNESDAY)}, 09:00`,
  ]);

  await undo("Count the plums").click();
  await change("Count the plums").getByText("Undone").waitFor();
  await undo("Send the table").click();
  await change("Send the table").getByText("Undone").waitFor();
  const kept = (await tasks()).map(({ title, doneAt }): [string, boolean] => [title, doneAt !== null]);
  expect(kept.sort()).toEqual([["Count the pears", true], ["Count the plums", false]]);

  // The title leads to the task.
  await change("Count the plums").getByRole("link", { name: "Count the plums" }).click();
  await page.getByRole("complementary", { name: "Task" }).waitFor();
});

test("there is no Undo once the task has changed again", { tags: ["TASK-26"] }, async () => {
  const id = await add("Count the pears", { day: TUESDAY });
  await say("The pears take two hours", [{ task: "pears", minutes: 120 }]);
  await undo("Count the pears").waitFor();
  expect(await facts("Count the pears")).toEqual(["1 h → 2 h"]);
  // Somewhere else, such as in another window, just before the press arrives. The screen here doesn't know it yet.
  await page.route("**/api/tasks/undo", async (route) => {
    await patch(`/api/tasks/${id}`, { minutes: 90 });
    await route.continue();
  });
  await undo("Count the pears").click();
  await page.getByText("This task has changed again since").waitFor();
  expect((await task("Count the pears"))!.minutes).toBe(90);
  await page.reload();
  await change("Count the pears").getByText("Changed").waitFor();
  await tab("Tasks").waitFor();
  await expect.poll(() => undo("Count the pears").count()).toBe(0);
});
