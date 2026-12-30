import { randomUUID } from "node:crypto";
import { beforeEach, expect, test } from "vitest";
import { parseConfig } from "../server/config.ts";
import { TaskDesk } from "../server/taskDesk.ts";
import type { Meeting } from "../shared/calendar.ts";
import type { Message } from "../shared/chat.ts";
import { isSameTask, type Task, type TaskDraft, type TaskEdit, type TaskView } from "../shared/tasks.ts";
import { addExpert } from "./folders.ts";
import { azure, createChat, FIRST, get, host, patch, post, restartWith, settle, watchUntil } from "./harness.ts";

// What tsukibito does with the tasks of the user when they talk about them.

const [WEDNESDAY, THURSDAY, FRIDAY] = ["2027-01-13", "2027-01-14", "2027-01-15"] as const;
const { workday } = parseConfig("{}");
const NOW = new Date(`${WEDNESDAY}T08:31:00`);
const REVIEW: Meeting = {
  ...{ day: WEDNESDAY, from: 600, to: 660 },
  ...{ title: "Model\nreview", allDay: false, busy: true },
};

let desk: TaskDesk;
let left: string[];

beforeEach(() => {
  left = [];
  desk = new TaskDesk({
    tasks: host.tasks,
    situation: async () => ({ workday, meetings: [REVIEW], daysOff: host.tasks.list().daysOff, now: NOW }),
    leave: async (id) => void left.push(id),
  });
});

const add = (title: string, more: Partial<TaskDraft> = {}): string =>
  host.tasks.add({
    ...{ title, asker: "", due: null, dueTime: null, minutes: 60, start: null, day: null, project: null, source: "" },
    ...more,
  });
const all = () => host.tasks.list().tasks;
const change = async (...wishes: Parameters<TaskDesk["change"]>[0]) => desk.change(wishes, null);
const short = (id: string) => id.slice(0, 8);

test("tsukibito sees the tasks, the plan and the meetings", { tags: ["TASK-25"] }, async () => {
  const later = add("Send the\nprices", { asker: "Kim", due: THURSDAY, minutes: 90 });
  const first = add("Count the pears", { due: WEDNESDAY, dueTime: "15:00" });
  const done = add("Count the apples");
  host.tasks.change(done, { done: true });
  const seen = (await desk.look()).split("\n");
  expect(seen).toEqual([
    "Open tasks: id | title | who asked | due | minutes left | begins in the plan",
    `${short(first)} | Count the pears |  | ${WEDNESDAY} 15:00 | 60 | ${WEDNESDAY} 09:00`,
    `${short(later)} | Send the prices | Kim | ${THURSDAY} | 90 | ${WEDNESDAY} 11:00`,
    `Now it is Wednesday, ${WEDNESDAY} 08:31. The tasks for today end at 13:30`,
    "Everything can be done in time",
    "Meetings until 2027-01-19:",
    `${WEDNESDAY} 10:00-11:00 Model review`,
  ]);
});

test("a long list is cut for the model, and it is told so", { tags: ["TASK-25", "TOKEN-6"] }, async () => {
  for (let count = 0; count < 65; count++) add(`Task ${count}`, { minutes: 5 });
  const seen = await desk.look();
  expect(seen).toContain("Task 59");
  expect(seen).not.toContain("Task 60");
  expect(seen).toContain("5 more, planned later");
});

test("a conversation begins with the tasks that are due first", { tags: ["TASK-27"] }, async () => {
  const any = add("Count the pears");
  const later = add("Send the\nprices", { asker: "Kim", due: THURSDAY });
  const first = add("Check the curve", { due: THURSDAY, dueTime: "09:00" });
  host.tasks.change(first, { due: WEDNESDAY, dueTime: "15:00" });
  host.tasks.change(add("Count the apples"), { done: true });
  const lines = [
    "Open tasks of the user by now: id | title | who asked | due",
    `${short(first)} | Check the curve |  | ${WEDNESDAY} 15:00`,
    `${short(later)} | Send the prices | Kim | ${THURSDAY}`,
    `${short(any)} | Count the pears |  | `,
  ];
  expect(desk.glance()).toEqual(lines);

  for (let count = 0; count < 20; count++) add(`Task ${count}`);
  expect(desk.glance()).toHaveLength(21);
  expect(desk.glance()[0]).toContain("by now, 20 of 23:");
  for (const { id } of [...all()]) host.tasks.delete(id);
  expect(desk.glance()).toEqual([]);
});

test("each topic gets the open tasks once", { tags: ["TASK-27", "TOKEN-6"] }, async () => {
  await restartWith({ words: ["ok"] });
  add("Count the pears");
  const project = (await (await post("/api/projects", { name: "Move" })).json()).id;
  const told = async (to: object, ...texts: string[]) => {
    const id = await createChat(to);
    for (const text of texts) {
      await post(`/api/chats/${id}/messages`, { text, model: FIRST });
      await watchUntil(id, ({ running, messages }) => !running && messages.at(-1)?.role === "assistant");
      await settle();
    }
    return JSON.stringify(azure.requests.at(-1)!.body).split("Open tasks of the user").length - 1;
  };
  expect(await told({ ongoing: true }, "Hello", "And now?")).toBe(1);
  expect(await told({ ongoing: true }, "Something else")).toBe(1);
  expect(await told({ project }, "Hello")).toBe(0);
});

test("tsukibito adds a task with what the user has said", { tags: ["TASK-25", "TASK-26"] }, async () => {
  const { text, edits } = await desk.change(
    [{ title: "Send the table", asker: "Lee", due: `${THURSDAY} 11:00`, minutes: 30 }],
    "move",
  );
  const [task] = all();
  expect(task).toMatchObject({ title: "Send the table", asker: "Lee", due: THURSDAY, dueTime: "11:00", minutes: 30 });
  expect(task).toMatchObject({ project: "move", source: "", doneAt: null });
  expect(edits).toEqual([
    { before: null, after: task, planned: { before: null, after: { day: WEDNESDAY, at: 9 * 60 } } },
  ]);
  expect(text).toContain(`${short(task!.id)} | Send the table | Lee | ${THURSDAY} 11:00 | 30 | ${WEDNESDAY} 09:00`);

  await change({ title: "Tidy up" });
  expect(all()[1]).toMatchObject({ asker: "", due: null, minutes: 60, project: null });
});

test("a task that is put off takes its due date along", { tags: ["TASK-26"] }, async () => {
  const id = add("Price sheet", { asker: "Kim", due: WEDNESDAY, dueTime: "15:00", start: FRIDAY });
  const { edits } = await change({ task: "price", day: THURSDAY });
  expect(all()[0]).toMatchObject({ id, day: THURSDAY, due: THURSDAY, dueTime: null, start: null });
  expect(edits[0]!.planned).toEqual({
    before: { day: FRIDAY, at: 9 * 60 },
    after: { day: THURSDAY, at: 9 * 60 },
  });

  // It stays where the task is done in time, and where the user has said something about it.
  await change({ task: short(id), day: WEDNESDAY });
  expect(all()[0]).toMatchObject({ day: WEDNESDAY, due: THURSDAY });
  await change({ task: short(id), day: FRIDAY, due: "" });
  expect(all()[0]).toMatchObject({ day: FRIDAY, due: null });
  await change({ task: short(id), day: "" });
  expect(all()[0]).toMatchObject({ day: null });
});

test("says how much time is missing after a change", { tags: ["TASK-25"] }, async () => {
  add("Write the report", { due: WEDNESDAY, minutes: 360 });
  const { text } = await change({ title: "Check the numbers", due: WEDNESDAY, minutes: 60 });
  // Six hours are left between the meeting, the break and what stays free.
  expect(text).toContain("The tasks for today end at 16:30");
  expect(text).toMatch(new RegExp(`90 minutes are missing until ${WEDNESDAY}$`));
});

test("finishing and deleting ends the work of an expert", { tags: ["TASK-24", "TASK-25"] }, async () => {
  const [pears, apples] = [add("Count the pears", { asker: "Kim" }), add("Count the apples")];
  const { text, edits } = await change({ task: "pears", done: true }, { task: "APPLES", delete: true });
  expect(left).toEqual([pears, apples]);
  expect(all().map(({ id, doneAt }) => [id, doneAt !== null])).toEqual([[pears, true]]);
  expect(edits.map(({ before, after }) => [before?.id, after?.id])).toEqual([
    [pears, pears],
    [apples, undefined],
  ]);
  expect(text).toContain("Nothing is left for today");

  await change({ task: short(pears), done: false });
  expect(all()[0]!.doneAt).toBeNull();
});

test("changes nothing if it isn't clear what is meant", { tags: ["TASK-25"] }, async () => {
  const [pears, plums] = [add("Count the pears", { asker: "Kim" }), add("Count the plums", { asker: "Kim" })];
  const before = structuredClone(all());
  const wrong: [wishes: Parameters<TaskDesk["change"]>[0], reason: string][] = [
    [[{ task: "kim", day: THURSDAY }], `${short(pears)} Count the pears (Kim)\n${short(plums)} Count the plums (Kim)`],
    [[{ task: "pears", done: true }, { task: "bananas", done: true }], 'No open task has the words "bananas"'],
    [[{ task: " ", done: true }], "No open task has the words"],
    [[{ task: "pears", done: true }, { task: short(pears), minutes: 30 }], "Name each task only once"],
    [[{ minutes: 30 }], "A new task needs a title"],
    [[{ title: "Pears", done: true }], "Say which task is meant"],
    [[{ title: "Pears", delete: true }], "Say which task is meant"],
    [[{ task: "pears", due: "tomorrow" }], "due"],
    [[{ task: "pears", due: `${THURSDAY} 3pm` }], "Write a time as HH:mm"],
    [[{ task: "pears", minutes: 0 }], "minutes"],
  ];
  for (const [wishes, reason] of wrong) await expect(change(...wishes), reason).rejects.toThrow(reason);
  expect(all()).toEqual(before);
  expect(left).toEqual([]);
});

test("a change can be undone until the task changes again", { tags: ["TASK-26"] }, async () => {
  const undo = async ({ before, after }: TaskEdit) => (await post("/api/tasks/undo", { before, after })).status;
  const [pears, apples, plums] = [add("Count the pears", { source: "Hi" }), add("Count the apples"), add("Count the plums")];
  const before = structuredClone(all());
  const { edits } = await change(
    { task: "pears", minutes: 90, day: THURSDAY },
    { task: "apples", delete: true },
    { task: "plums", done: true },
    { title: "Count the figs" },
  );
  for (const edit of edits) expect(await undo(edit)).toBe(204);
  expect(all().toSorted((a, b) => a.title.localeCompare(b.title))).toEqual(
    before.toSorted((a, b) => a.title.localeCompare(b.title)),
  );
  // Twice doesn't work, and neither does it after another change.
  expect(await undo(edits[0]!)).toBe(409);
  const again = await change({ task: short(pears), minutes: 30 });
  await patch(`/api/tasks/${pears}`, { minutes: 45 });
  const response = await post("/api/tasks/undo", { before: again.edits[0]!.before, after: again.edits[0]!.after });
  expect(await response.json()).toEqual({ error: { code: "task-changed" } });
  expect(all().find(({ id }) => id === pears)!.minutes).toBe(45);
  expect([apples, plums].every((id) => all().some((task) => task.id === id))).toBe(true);

  const wrong = { before: null, after: { ...edits[0]!.after, minutes: "many" } };
  expect((await post("/api/tasks/undo", wrong)).status).toBe(400);
});

test("two tasks are the same whatever the order of their fields", { tags: ["TASK-26"] }, () => {
  const task = { ...host.tasks.get(add("Pears")), help: { request: randomUUID() } };
  const turned = Object.fromEntries(Object.entries(task).reverse()) as Task;
  expect(isSameTask(task, turned)).toBe(true);
  expect(isSameTask(task, { ...task, title: "Apples" })).toBe(false);
  expect(isSameTask(null, null)).toBe(true);
  expect(isSameTask(task, null)).toBe(false);
});

test("a conversation shows what has changed, also later", { tags: ["TASK-25", "TASK-26"] }, async () => {
  addExpert("stock", "Stock");
  const calls = [
    { name: "manage_tasks", args: {} },
    { name: "manage_tasks", args: { changes: [{ task: "pears", minutes: 90 }] } },
  ];
  await restartWith({ words: ["Noted."], calls });
  const id = add("Count the pears", { due: "2099-01-15" });
  const chat = await createChat();
  await post(`/api/chats/${chat}/messages`, { text: "The pears take 90 minutes", model: FIRST });
  const { messages } = await watchUntil(chat, (state) => !state.running);
  const isShown = ({ role }: Message) => role === "tasks";
  expect(messages.filter(isShown)).toHaveLength(1);
  const { edits } = messages.find(isShown)!;
  expect(edits).toMatchObject([{ before: { id, minutes: 60 }, after: { id, minutes: 90 } }]);
  expect((await get<TaskView>("/api/tasks")).tasks[0]!.minutes).toBe(90);
  // It looked first, and got what a person would read in the app.
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain(`${short(id)} | Count the pears`);

  await restartWith({ words: ["ok"] });
  const later = await watchUntil(chat, (state) => state.messages.length > 0);
  expect(later.messages.find(isShown)!.edits).toEqual(edits);

  // An expert has no such tool.
  const direct = await createChat({ expert: "stock" });
  await post(`/api/chats/${direct}/messages`, { text: "Hello", model: FIRST });
  await watchUntil(direct, (state) => !state.running);
  expect(JSON.stringify(azure.requests.at(-1)!.body)).not.toContain("manage_tasks");
});
