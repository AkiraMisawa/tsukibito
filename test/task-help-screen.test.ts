import { beforeEach, expect, test } from "vitest";
import { addDays, localDay, mondayOf } from "../shared/days.ts";
import type { Task, TaskDraft, TaskView } from "../shared/tasks.ts";
import { open, page, person, tab } from "./browser.ts";
import { addExpert } from "./folders.ts";
import { azure, get, post, put, restartWith, settle } from "./harness.ts";

// Tasks that experts do, on the screen. It is always a Saturday there. On a working day, tasks
// without a due date would fill what is left of it.

const SATURDAY = addDays(mondayOf(localDay(new Date())), 12);

const REPLY = "Hi Kim,\n\nthere are 12 pears.";
const SLOW = { words: ["a", "b", "c", "d", "e"], delayMs: 1000 };
const finish = {
  by: "Instructions for pears",
  name: "finish_request",
  args: { conclusion: "12 pears", reply: REPLY },
};

const main = () => page.getByRole("main");
const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
const region = (name: string) => main().getByRole("region", { name });
const pane = () => page.getByRole("complementary", { name: "Task" });
const toast = () => page.getByRole("status");
const intake = () => page.getByRole("textbox", { name: /^Paste a message/ });
const message = () => pane().getByLabel("Message to Kim");
const read = async (): Promise<Task> => (await get<TaskView>("/api/tasks")).tasks[0]!;
const copied = async () =>
  (await page.evaluate(() => navigator.clipboard.readText())).replaceAll("\r\n", "\n");

async function add(title: string, more: Partial<TaskDraft> = {}): Promise<string> {
  const nothing = { asker: "", due: null, dueTime: null, start: null, day: null, project: null };
  const draft = { title, minutes: 60, source: "", ...nothing, ...more };
  return (await (await post("/api/tasks", draft)).json()).id;
}

async function openTasks(): Promise<void> {
  await page.clock.setFixedTime(new Date(`${SATURDAY}T09:00:00`));
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await open();
  await tab("Tasks").click();
  await intake().waitFor();
}

beforeEach(() => {
  addExpert("pears", "Pear counter");
  addExpert("bonds", "Bond desk");
});

test("an expert does a new task, and the user sends the reply", { tags: ["TASK-18", "TASK-19", "TASK-20", "TASK-21"] }, async () => {
  await restartWith({ words: ["Counted them"], calls: [finish] });
  await openTasks();
  await intake().fill("Hi, this is Kim. Could you count the pears by tomorrow 3pm?");
  await main().getByText("Pear counter can do this.").waitFor();
  await button("Let Pear counter do it").click();
  await main().getByText("Pear counter begins as soon as you add it.").waitFor();
  expect(azure.requests).toHaveLength(0);
  await button("Add").click();
  await toast().getByText("Pear counter begins with it.").waitFor();

  const row = region("To check").getByRole("listitem");
  await row.getByText("Kim · 15 min · Pear counter: 12 pears").waitFor();
  expect(await region("Today").getByRole("listitem").count()).toBe(0);
  await row.getByRole("link").click();
  await expect.poll(() => message().inputValue()).toBe(REPLY);
  await message().fill("12, Kim!");
  await button("Copy and finish").click();
  await toast().getByText('Copied, you can paste it now. "Count the pears" is done.').waitFor();
  expect(await copied()).toBe("12, Kim!");
  expect(await read()).toMatchObject({ doneAt: expect.any(String), help: { reply: "12, Kim!" } });
  await pane().getByRole("heading", { name: "Message to Kim" }).waitFor();
  await pane().getByText("12, Kim!").waitFor();

  await button("Undo").click();
  await message().waitFor();
  expect((await read()).doneAt).toBeNull();
});

test("a task goes to an expert later, and back again", { tags: ["TASK-18", "TASK-19", "TASK-24"] }, async () => {
  await restartWith(SLOW);
  await add("Count the pears");
  await openTasks();
  await region("Without a due date").getByRole("button", { name: "Let Pear counter do it" }).click();
  await region("Experts are at work").getByText("Yourself · 1 h · Pear counter is working on it.").waitFor();
  await region("Experts are at work").getByRole("link").click();
  await pane().getByRole("heading", { name: "Pear counter" }).waitFor();

  await pane().getByRole("link", { name: "See the conversation" }).click();
  await page.getByRole("link", { name: "See the task" }).click();
  await pane().getByRole("button", { name: "I'll do it myself" }).click();
  await toast().getByText('"Count the pears" is yours again.').waitFor();
  // There was nothing yet that could come back.
  expect(await button("Undo").count()).toBe(0);
  await settle();

  // Another expert can do it as well.
  const expert = pane().getByLabel("Expert");
  await expect.poll(() => expert.inputValue()).toBe("pears");
  await expert.selectOption("Bond desk");
  await pane().getByRole("button", { name: "Let the expert do it" }).click();
  await pane().getByRole("heading", { name: "Bond desk" }).waitFor();
  await button("Undo").click();
  await pane().getByRole("button", { name: "Let the expert do it" }).waitFor();
});

test("what an expert has written comes back with an undo", { tags: ["TASK-11", "TASK-24"] }, async () => {
  await restartWith({ words: ["Counted them"], calls: [finish] });
  await post(`/api/tasks/${await add("Count the pears", { asker: "Kim" })}/help`, { expert: "pears", starts: false });
  await settle();
  await openTasks();
  await region("To check").getByRole("link").click();
  await message().fill("Twelve");
  await pane().getByRole("button", { name: "I'll do it myself" }).click();
  await region("Without a due date").getByText("Kim · 1 h").waitFor();
  await button("Undo").click();
  await expect.poll(() => message().inputValue()).toBe("Twelve");

  await pane().getByRole("button", { name: "Delete" }).click();
  await main().getByText("There are no tasks yet").waitFor();
  await button("Undo").click();
  await region("To check").getByRole("link").click();
  await expect.poll(() => message().inputValue()).toBe("Twelve");
});

test("the reply and the fields of a task are saved when a key takes them away", { tags: ["SCREEN-23"] }, async () => {
  await restartWith({ words: ["Counted them"], calls: [finish] });
  await post(`/api/tasks/${await add("Count the pears", { asker: "Kim" })}/help`, { expert: "pears", starts: false });
  await settle();
  await openTasks();
  await region("To check").getByRole("link").click();
  await message().fill("Twelve");
  await message().press("ControlOrMeta+.");
  await expect.poll(async () => (await read()).help?.reply).toBe("Twelve");

  await page.keyboard.press("ControlOrMeta+.");
  await expect.poll(() => message().inputValue()).toBe("Twelve");
  await pane().getByLabel("What to do").fill("Count the apples");
  await page.keyboard.press("ControlOrMeta+1");
  await expect.poll(async () => (await read()).title).toBe("Count the apples");
});

test("the user lets an expert begin by itself", { tags: ["TASK-22"] }, async () => {
  await restartWith({ words: ["Counted them"], calls: [finish] });
  await openTasks();
  await person("Pear counter").click();
  await tab("Settings").click();
  const mode = page.getByLabel("Your tasks in this field");
  expect(await mode.locator("option:checked").textContent()).toBe("Asks before it begins");
  await mode.selectOption({ label: "Begins as soon as you add one" });
  await expect.poll(async () => (await get<TaskView>("/api/tasks")).modes).toEqual({ pears: "auto" });

  await person("tsukibito").click();
  await tab("Tasks").click();
  await intake().fill("Count the pears");
  await main().getByText("Pear counter begins as soon as you add it.").waitFor();
  await button("I'll do it myself").click();
  await main().getByText("Pear counter can do this.").waitFor();
  await intake().press("Enter");
  await region("Without a due date").getByText("Count the pears").waitFor();
  expect((await read()).help).toBeUndefined();

  // The choice was for that task only. Enter counts even before the screen has said who begins.
  await intake().fill("Count all pears");
  await intake().press("Enter");
  await intake().press("Enter");
  await region("To check").getByText("Count all pears").waitFor();
  expect(azure.requests).toHaveLength(2);
  expect((await get<TaskView>("/api/tasks")).tasks).toHaveLength(2);

  await put("/api/tasks/modes/pears", { mode: "never" });
  await region("Without a due date").getByRole("link").click();
  await pane().waitFor();
  const choices = () => pane().getByLabel("Expert").locator("option").allTextContents();
  await expect.poll(choices).toEqual(["Choose an expert", "Bond desk"]);
});

test("the task stays in the plan if the expert can't begin", { tags: ["TASK-23"] }, async () => {
  await put("/api/tasks/modes/pears", { mode: "auto" });
  await openTasks();
  await intake().fill("Count the pears");
  await main().getByText("Pear counter begins as soon as you add it.").waitFor();
  // Another task can use up what is left in the meantime.
  await page.route("**/api/tasks/helpers", async (route) => {
    const response = await route.fetch();
    await post("/api/triggers/pause", { paused: true });
    await route.fulfill({ response });
  });
  await button("Add").click();
  await main().getByText("The expert hasn't begun by itself").waitFor();
  await expect.poll(() => intake().inputValue()).toBe("");
  expect((await read()).help).toBeUndefined();
});
