import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "vitest";
import { addDays, localDay, mondayOf } from "../../shared/days.ts";
import type { Task, TaskDraft, TaskView } from "../../shared/tasks.ts";
import { azure, get, patch, post, put } from "../../test/harness.ts";
import { cells, context, inside, open, page, person, tab } from "./browser.ts";

// The user's tasks on the screen. It is always Monday, 9:00, of the next week there, so that the
// days of the week are the same in every run.

const [MONDAY, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY] = [0, 1, 2, 3, 4].map((count) =>
  addDays(mondayOf(localDay(new Date())), 7 + count),
) as [string, string, string, string, string];

const main = () => page.getByRole("main");
const button = (name: string | RegExp) => page.getByRole("button", { name, exact: false });
const region = (name: string | RegExp) => main().getByRole("region", { name, exact: false });
const pane = () => page.getByRole("complementary", { name: "Task", exact: false });
const toast = () => page.getByRole("status");
const intake = () => page.getByRole("textbox", { name: /^Paste a message/ });
const draft = () => region("New task");
const field = (name: string) => draft().getByLabel(name);
const show = (view: string) =>
  page.getByRole("navigation", { name: "Ways to see", exact: false }).getByRole("link", { name: view, exact: false }).click();
/** Windows changes the ends of lines in the clipboard. */
const copied = async () =>
  (await page.evaluate(() => navigator.clipboard.readText())).replaceAll("\r\n", "\n");
const tasks = async () => (await get<TaskView>("/api/tasks")).tasks;
/** The titles in a part of the list */
const titles = (part: string) => inside(region(part), "b").allTextContents();
/** The column of a day in the calendar */
const column = (day: string) => {
  const date = new Date(`${day}T12:00:00`);
  const options = { month: "short", day: "numeric", weekday: "short" } as const;
  return region(new RegExp(`^${date.toLocaleDateString("en", options)}$`));
};

async function add(title: string, more: Partial<TaskDraft> = {}): Promise<string> {
  const nothing = { asker: "", due: null, dueTime: null, start: null, day: null, project: null };
  const draft = { title, minutes: 60, source: "", ...nothing, ...more };
  return (await (await post("/api/tasks", draft)).json()).id;
}

async function openTasks(): Promise<void> {
  await context.clock.setFixedTime(new Date(`${MONDAY}T09:00:00`));
  await open();
  await tab("Tasks").click();
  await intake().waitFor();
}

/** Pastes a text while no field has the focus. */
const paste = (text: string) =>
  page.evaluate((text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    const options = { bubbles: true, cancelable: true, clipboardData };
    return document.body.dispatchEvent(new ClipboardEvent("paste", options));
  }, text);

test("a pasted message becomes a task", { tags: ["TASK-1", "TASK-9", "TASK-11"] }, async () => {
  await openTasks();
  await main().getByText("There are no tasks yet", { exact: false }).waitFor();
  await paste("Hi, this is Kim. Could you count the pears by Thursday 3pm?");
  expect(await inside(draft(), "mark").allTextContents()).toEqual(["Kim", "by Thursday 3pm"]);
  expect(await field("What to do").inputValue()).toBe("Count the pears");
  expect(await field("Who asked").inputValue()).toBe("Kim");
  expect(await field("Due").inputValue()).toBe(THURSDAY);
  expect(await field("Time").inputValue()).toBe("15:00");
  expect(await tasks()).toEqual([]);

  // What was read can be corrected.
  await field("What to do").fill("Count all pears");
  await field("Time").fill("12:00");
  await field("Time it still takes").selectOption({ label: "2 h" });
  await button("Add").click();
  await toast().getByText('"Count all pears" is in the plan: by Thu', { exact: false }).waitFor();
  await expect.poll(() => intake().inputValue()).toBe("");
  const due = { asker: "Kim", due: THURSDAY, dueTime: "12:00", minutes: 120 };
  await expect.poll(() => titles("Today")).toEqual(["Count all pears"]);
  expect(await tasks()).toMatchObject([{ title: "Count all pears", ...due }]);
  await region("Today").getByText("2 h of 6 h 30 min", { exact: false }).waitFor();

  await button("Undo").click();
  await main().getByText("There are no tasks yet", { exact: false }).waitFor();

  // A line that the user writes is enough, too.
  await intake().pressSequentially("Water the plants by tomorrow");
  await page.keyboard.press("Enter");
  await expect.poll(() => titles("Today")).toEqual(["Water the plants"]);

  // A second message doesn't push out the first one.
  await paste("Order boxes");
  await intake().blur();
  await paste("Tidy up");
  await expect.poll(() => intake().inputValue()).toBe("Order boxes\n\nTidy up");
  expect(azure.requests).toEqual([]);
});

test("the user can write the next message while one is saved", { tags: ["TASK-1"] }, async () => {
  await openTasks();
  let answer = Promise.withResolvers<"continue" | "abort">();
  await context.route("**/api/tasks", async (route) => {
    if (route.request.method !== "POST") return route.fallback();
    await route[await answer.promise]();
  });

  await intake().fill("Count the pears");
  await intake().press("Enter");
  await intake().press("Enter");
  await intake().fill("Order boxes");
  answer.resolve("continue");
  await toast().getByText('"Count the pears" is in the plan', { exact: false }).waitFor();
  expect(await intake().inputValue()).toBe("Order boxes");
  expect(await tasks()).toMatchObject([{ title: "Count the pears" }]);

  answer = Promise.withResolvers();
  await field("What to do").fill("Order ten boxes");
  await intake().press("Enter");
  await intake().fill("Tidy up");
  answer.resolve("abort");
  await main().getByRole("alert").waitFor();
  await expect.poll(() => intake().inputValue()).toBe("Order boxes\n\nTidy up");
  expect(await field("What to do").inputValue()).toBe("Order ten boxes");
  expect(await tasks()).toHaveLength(1);
});

test("an unclear due date is asked for", { tags: ["TASK-2"] }, async () => {
  await openTasks();
  await intake().fill("Bob needs the list on Wednesday");
  await draft().getByText("The message doesn't say clearly when this is due.", { exact: false }).waitFor();
  const offers = draft().getByRole("button", { name: /^by/ });
  expect(await offers.count()).toBe(4);
  expect(await offers.allTextContents()).toMatchObject({ 1: "by today", 2: "by tomorrow" });
  await offers.first().click();
  expect(await field("Due").inputValue()).toBe(WEDNESDAY);
  await button("Discard").click();
  expect(await draft().count()).toBe(0);
  expect(await intake().inputValue()).toBe("");

  // A field for a date passes on every year while it is being typed.
  await intake().fill("Tidy up");
  await field("Due").fill("0002-01-01");
  await draft().getByText("The message doesn't say clearly when this is due.", { exact: false }).waitFor();
  // A task needs a title.
  await field("What to do").fill("");
  await field("Who asked").focus();
  await expect.poll(() => button("Add").isDisabled()).toBe(true);
});

test("a message changes the due date of a known task", { tags: ["TASK-4"] }, async () => {
  await add("Count the pears", { asker: "Kim", due: MONDAY, source: "Count them" });
  await openTasks();
  await intake().fill("This is Kim. The pears have time.");
  await draft()
    .getByLabel("This is", { exact: false })
    .selectOption({ label: 'a new due date for "Count the pears"' });
  expect(await button("Change the due date").isDisabled()).toBe(true);
  await intake().fill("This is Kim. The pears have time, I need them by Friday.");
  await button("Change the due date").click();
  await toast().getByText('"Count the pears" has to be done by', { exact: false }).waitFor();
  const [task] = await tasks();
  expect(task!.due).toBe(FRIDAY);
  expect(task!.source).toMatch(/^Count them\n\nThis is Kim/);
  await button("Undo").click();
  await expect
    .poll(async () => (await tasks())[0])
    .toMatchObject({ due: MONDAY, source: "Count them" });
});

test("missing time is said before and after", { tags: ["TASK-8", "TASK-16"] }, async () => {
  // Without the free time for sudden requests, there are 8 hours.
  await add("Write the report", { asker: "Sato", due: MONDAY, minutes: 360 });
  await openTasks();
  expect(await page.getByRole("alert").count()).toBe(0);
  await intake().fill("Count the pears by today");
  await draft().getByText("With this, 30 min would be missing by today.", { exact: false }).waitFor();
  await button("Add").click();
  const notice = page.getByRole("alert");
  await notice.getByText("In any order, 30 min is missing by today.", { exact: false }).waitFor();
  await notice.getByText("It would fit into the time that is kept free", { exact: false }).waitFor();
  // What Kim asked for ends too late, and there is nobody else to ask.
  await region("Today").getByRole("link", { name: "Count the pears", exact: false }).click();
  await pane().getByLabel("Who asked", { exact: false }).fill("Kim");
  await pane().getByLabel("Due").focus();
  await button("Copy a message to ask Kim for more time").click();
  await toast().getByText("Copied.", { exact: false }).waitFor();
  expect(await copied()).toMatch(
    /^Hi Kim,\n\nI won't be able to finish "Count the pears" in time\. Would Tue/,
  );
  await region("Today").getByText("can't be done by today", { exact: false }).waitFor();

  await page
    .getByRole("navigation", { name: "Views", exact: false })
    .getByRole("link", { name: "Conversation", exact: false })
    .click();
  await main().getByText("Nothing needs your decision now. 30 min is missing by today.", { exact: false }).waitFor();
  await main().getByText("2 tasks, done by", { exact: false }).getByRole("link", { name: "See the plan", exact: false }).click();
  await region("Today").waitFor();
});

test("the list says what comes when", { tags: ["TASK-7", "TASK-9"] }, async () => {
  await add("Write the report", { due: TUESDAY, minutes: 600 });
  await add("Fix the scale", { due: addDays(MONDAY, -7) });
  await add("Collect the limits", { due: FRIDAY, start: THURSDAY });
  await add("Order boxes", { day: WEDNESDAY });
  await add("Tidy up", { minutes: 1200 });
  await add("Build a shelf", { minutes: 6000, due: addDays(MONDAY, 300) });
  await openTasks();
  await expect.poll(() => titles("Today")).toEqual(["Fix the scale", "Write the report"]);
  await region("Today").getByText("was due", { exact: false }).waitFor();
  await region("Today").getByText("goes on until tomorrow", { exact: false }).waitFor();
  expect(await titles("tomorrow")).toEqual(["Build a shelf"]);
  expect(await titles("Not yet")).toEqual(["Collect the limits"]);
  expect(await titles("Without a due date")).toEqual(["Tidy up"]);
  expect(await main().getByText("day chosen by you", { exact: false }).count()).toBe(1);

  // A task without any time for it is still there.
  await add("Move the stock", { minutes: 6000, day: addDays(MONDAY, 200) });
  await expect.poll(() => titles("No time found")).toEqual(["Move the stock"]);
});

test(
  "a task is changed, finished, opened again and deleted",
  { tags: ["TASK-11", "TASK-12"] },
  async () => {
    await add("Count the pears", { asker: "Kim", due: MONDAY, source: "Please count them" });
    await openTasks();
    await region("Today").getByRole("link", { name: "Count the pears", exact: false }).click();
    await pane().getByText("Please count them", { exact: false }).waitFor();
    const change = async (name: string, value: string, expected: Partial<Task>) => {
      await pane().getByLabel(name).fill(value);
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await tasks())[0]).toMatchObject(expected);
    };
    await change("What to do", "Count all pears", { title: "Count all pears" });
    await change("Time", "16:30", { dueTime: "16:30" });
    // Without a day, the time says nothing.
    await change("Due", "", { due: null, dueTime: null });
    await change("Not before", TUESDAY, { start: TUESDAY });
    // A task always has a title.
    await pane().getByLabel("What to do", { exact: false }).fill("");
    await page.keyboard.press("Enter");
    await expect.poll(() => pane().getByLabel("What to do", { exact: false }).inputValue()).toBe("Count all pears");

    await button("Mark as done").click();
    await toast().getByText('"Count all pears" is done.', { exact: false }).waitFor();
    await button("Copy a message to Kim").click();
    await toast().getByText("Copied.", { exact: false }).waitFor();
    expect(await copied()).toBe('Hi Kim,\n\n"Count all pears" is done. Please have a look.');
    // It can still be taken back.
    await button("Undo").click();
    await expect.poll(async () => (await tasks())[0]!.doneAt).toBeNull();

    await page.getByRole("checkbox", { name: 'Finish "Count all pears"', exact: false }).click();
    await page.getByRole("checkbox", { name: 'Open "Count all pears" again', exact: false }).waitFor();
    await show("Finished");
    await expect.poll(cells).toEqual(expect.arrayContaining(["Count all pears", "Kim"]));
    await main().getByRole("link", { name: "Count all pears", exact: false }).click();
    await pane().getByText("No due date", { exact: false }).waitFor();
    await pane().getByRole("button", { name: "Open again", exact: false }).click();
    await main().getByText("Nothing has been finished yet.", { exact: false }).waitFor();

    await show("List");
    await main().getByRole("link", { name: "Count all pears", exact: false }).click();
    await pane().getByRole("button", { name: "Delete", exact: false }).click();
    await main().getByText("There are no tasks yet", { exact: false }).waitFor();
    await button("Undo").click();
    await region("Not yet").getByText("Count all pears", { exact: false }).waitFor();
    expect(await tasks()).toMatchObject([{ start: TUESDAY, source: "Please count them" }]);
  },
);

test("a task is dragged to another day", { tags: ["TASK-7", "TASK-8", "TASK-10"] }, async () => {
  await context.setViewport({ width: 1400, height: 1200 });
  await add("Count the pears", { due: TUESDAY, start: MONDAY });
  await add("Write the report", { due: WEDNESDAY, minutes: 360 });
  await openTasks();
  await show("Calendar");
  const slot = (day: string, name: string) => column(day).getByRole("link", { name, exact: false });
  await slot(MONDAY, "Count the pears 09:00").waitFor();
  await slot(MONDAY, "Write the report 10:00").waitFor();
  await column(TUESDAY).getByRole("link", { name: "Due: Count the pears", exact: false }).waitFor();

  await slot(MONDAY, "Count the pears 09:00").dragTo(inside(column(THURSDAY), ".hours"));
  await toast().getByText('"Count the pears" is planned for', { exact: false }).waitFor();
  await slot(THURSDAY, "Count the pears 09:00").waitFor();
  expect((await tasks())[0]).toMatchObject({ day: THURSDAY, start: MONDAY });
  const notice = page.getByRole("alert");
  await notice
    .getByText("With the days that you have chosen, 1 h is missing by tomorrow.", { exact: false })
    .waitFor();
  await button("Let the plan choose the days").click();
  await slot(MONDAY, "Count the pears 09:00").waitFor();
  await button("Undo").click();
  await slot(THURSDAY, "Count the pears 09:00").waitFor();

  // It has to be possible on the chosen day.
  await patch(`/api/tasks/${(await tasks())[0]!.id}`, { start: THURSDAY });
  await slot(THURSDAY, "Count the pears 09:00").click();
  await expect.poll(() => pane().getByLabel("Not before", { exact: false }).inputValue()).toBe(THURSDAY);
  await page.keyboard.press("ControlOrMeta+.");
  await expect.poll(() => pane().count()).toBe(0);
  await page.keyboard.press("ControlOrMeta+.");
  await pane().getByRole("link", { name: "Close", exact: false }).click();
  await expect.poll(() => pane().count()).toBe(0);
  await slot(THURSDAY, "Count the pears 09:00").dragTo(inside(column(TUESDAY), ".hours"));
  await slot(TUESDAY, "Count the pears 09:00").waitFor();
  expect((await tasks())[0]).toMatchObject({ day: TUESDAY, start: null });
});

test(
  "the calendar shows meetings and days off",
  { tags: ["TASK-6", "TASK-10", "TASK-13", "TASK-14", "TASK-15"] },
  async () => {
    const event = (uid: string, day: string, from: string, to: string, more: string) =>
      `BEGIN:VEVENT\nUID:${uid}\nDTSTART:${day.replaceAll("-", "")}${from}\nDTEND:${day.replaceAll("-", "")}${to}\n${more}\nEND:VEVENT\n`;
    const calendar = [
      event("a", MONDAY, "T090000", "T100000", "SUMMARY:Weekly"),
      event("b", MONDAY, "T093000", "T103000", "SUMMARY:Interview"),
      event("c", MONDAY, "T140000", "T150000", "TRANSP:TRANSPARENT\nSUMMARY:Hold"),
      // Before the working day, at its end, and on a Saturday
      event("d", TUESDAY, "T073000", "T074500", ""),
      `BEGIN:VEVENT\nUID:e\nDTSTART;VALUE=DATE:${WEDNESDAY.replaceAll("-", "")}\nSUMMARY:Trip\nEND:VEVENT\n`,
      event("f", addDays(MONDAY, 5), "T100000", "T110000", "SUMMARY:Release"),
    ].join("");
    const server = createServer((_, response) => {
      response.end(`BEGIN:VCALENDAR\n${calendar}END:VCALENDAR\n`);
    });
    await once(server.listen(0, "127.0.0.1"), "listening");
    const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/secret.ics`;
    await add("Count the pears", { due: MONDAY });
    for (const count of [1, 2, 3, 4]) await add(`Task ${count}`, { due: FRIDAY, minutes: 15 });
    await openTasks();
    await show("Calendar");
    await column(MONDAY).getByRole("link", { name: "Count the pears 09:00", exact: false }).waitFor();
    await column(FRIDAY).getByText("1 more", { exact: false }).waitFor();

    const sources = region("Calendars");
    await sources.getByRole("textbox", { name: "Address", exact: false }).fill("basic.ics");
    await button("Add a calendar").click();
    await sources.getByRole("alert").waitFor();
    await sources.getByRole("textbox", { name: "Address", exact: false }).fill(address);
    await button("Add a calendar").click();
    await sources.getByText(/^127\.0\.0\.1, read/).waitFor();
    expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain("secret.ics");

    // The task gives way to the meetings, which stand beside each other.
    await column(MONDAY).getByRole("link", { name: "Count the pears 10:30", exact: false }).waitFor();
    const boxes = ["Weekly", "Interview"].map((name) =>
      inside(column(MONDAY), `[title*="${name}"]`).boundingBox(),
    );
    const [weekly, interview] = await Promise.all(boxes);
    expect(weekly!.x + weekly!.width).toBeLessThanOrEqual(interview!.x);
    await inside(column(MONDAY), '[title*="Hold"]').waitFor();
    await inside(column(TUESDAY), '[title*="Busy"]').waitFor();
    await column(WEDNESDAY).getByText("Trip", { exact: false }).waitFor();
    await inside(column(addDays(MONDAY, 5)), '[title*="Release"]').waitFor();

    await column(MONDAY).getByRole("button", { name: "Take off", exact: false }).click();
    await column(TUESDAY).getByRole("link", { name: "Count the pears 09:00", exact: false }).waitFor();
    await column(MONDAY).getByText("Day off", { exact: false }).waitFor();
    await column(MONDAY).getByRole("button", { name: "Work after all", exact: false }).click();
    await column(MONDAY).getByRole("link", { name: "Count the pears 10:30", exact: false }).waitFor();

    await button("Week after").click();
    await column(addDays(MONDAY, 7)).waitFor();
    await button("Week before").click();
    await button("Week after").click();
    await button("This week").click();
    await column(MONDAY).waitFor();

    await button("Remove Work").click();
    await column(MONDAY).getByRole("link", { name: "Count the pears 09:00", exact: false }).waitFor();
    server.close();
  },
);

test("a project lists its tasks", { tags: ["TASK-17"] }, async () => {
  const response = await post("/api/projects", { name: "Move the stock" });
  const { id: project } = await response.json();
  await add("Order boxes", { due: FRIDAY, project });
  // An archived project gets no more tasks.
  const { id: old } = await (await post("/api/projects", { name: "Paint the hall" })).json();
  await put(`/api/projects/${old}/state`, { state: "archived" });
  await openTasks();
  await intake().fill("Count the pears by Thursday");
  expect(await inside(field("Project"), "option").allTextContents()).toEqual([
    "None",
    "Move the stock",
  ]);
  await field("Project").selectOption({ label: "Move the stock" });
  await button("Add").click();
  await region("Today").getByText("Count the pears", { exact: false }).waitFor();

  await person("Move the stock").click();
  const beside = page.getByRole("complementary");
  await beside.getByRole("link", { name: "Tasks" }).click();
  await expect
    .poll(() => inside(beside, "b").allTextContents())
    .toEqual(["Count the pears", "Order boxes"]);
  await beside.getByRole("checkbox", { name: 'Finish "Order boxes"', exact: false }).click();
  await beside.getByText("Finished lately (1)", { exact: false }).click();
  await beside.getByRole("checkbox", { name: 'Open "Order boxes" again', exact: false }).waitFor();
  await beside.getByRole("link", { name: "See the plan", exact: false }).click();
  await region("Today").waitFor();
  await show("Finished");
  await expect.poll(cells).toContain("Move the stock");
});

test("the settings say when the user works", { tags: ["TASK-6"] }, async () => {
  await add("Count the pears");
  await openTasks();
  await show("Calendar");
  await page.getByRole("link", { name: /^Working hours/ }).click();
  const start = page.getByRole("textbox", { name: "Start of the working day", exact: false });
  expect(await start.inputValue()).toBe("09:00");
  await start.fill("10:00");
  await start.press("Enter");
  const days = page.getByRole("group", { name: "Working days", exact: false });
  await days.getByRole("checkbox", { name: "Mon", exact: false }).click();
  const workday = async () => (await get<TaskView>("/api/tasks")).workday;
  await expect.poll(workday).toMatchObject({ start: "10:00", days: [2, 3, 4, 5] });
  // The day would end before it starts.
  const end = page.getByRole("textbox", { name: "End of the working day", exact: false });
  await end.fill("08:00");
  await end.press("Enter");
  await page.getByRole("alert").waitFor();
  expect((await workday()).end).toBe("18:00");

  await page.back();
  await column(TUESDAY).getByRole("link", { name: "Count the pears 10:00", exact: false }).waitFor();
});

test("a task opens although the screen changes just when its link is pressed", { tags: ["SCREEN-18"] }, async () => {
  await add("Count the pears");
  // The browser has the new address at once, and tells the page of it a moment later. That moment ends here with "tell".
  await context.addInitScript(() => {
    let holds = false;
    addEventListener("hold", () => (holds = true));
    addEventListener("hashchange", (event) => holds && event.stopImmediatePropagation());
    addEventListener("tell", () => {
      holds = false;
      dispatchEvent(new HashChangeEvent("hashchange"));
    });
  });
  const say = (what: string) => page.evaluate((what) => dispatchEvent(new Event(what)), what);
  await openTasks();
  await say("hold");
  await main().getByRole("link", { name: "Count the pears", exact: false }).click();
  await add("Count the apples");
  await main().getByText("Count the apples", { exact: false }).waitFor();
  expect(await pane().count()).toBe(0);
  await say("tell");
  await pane().getByRole("heading", { name: "Count the pears", exact: false }).waitFor();
});
