import { expect, test } from "vitest";
import type { Task, TaskDraft, TaskView } from "../shared/tasks.ts";
import { app, azure, get, host, ORIGIN, patch, post, restartWith } from "./harness.ts";

const DRAFT: TaskDraft = {
  title: "Count the pears",
  asker: "Kim",
  due: "2027-01-15",
  dueTime: "15:00",
  minutes: 60,
  start: null,
  day: null,
  project: null,
  source: "Please count the pears",
};
const WEEK_MS = 7 * 24 * 60 * 60_000;

const add = async (more: Partial<TaskDraft> = {}): Promise<string> =>
  (await (await post("/api/tasks", { ...DRAFT, ...more })).json()).id;
const view = () => get<TaskView>("/api/tasks");
const remove = (id: string) => app.request(`${ORIGIN}/api/tasks/${id}`, { method: "DELETE" });

test("keeps, changes and deletes tasks", { tags: ["TASK-11"] }, async () => {
  const [id, other] = [await add(), await add({ title: "Count the apples" })];
  await patch(`/api/tasks/${id}`, { minutes: 30, dueTime: null });
  await restartWith({ words: [] });
  const { tasks } = await view();
  expect(tasks).toHaveLength(2);
  expect(tasks[0]).toMatchObject({ ...DRAFT, id, minutes: 30, dueTime: null, doneAt: null });

  await remove(other);
  expect((await view()).tasks.map(({ id }) => id)).toEqual([id]);
  expect((await patch(`/api/tasks/${other}`, { minutes: 30 })).status).toBe(404);
});

test("refuses what can't be a task", { tags: ["TASK-2"] }, async () => {
  const wrong = [
    { title: " " },
    { due: "2027-02-30" },
    { due: "tomorrow" },
    { dueTime: "25:00" },
    { minutes: 0 },
    { priority: 1 },
  ];
  for (const more of wrong) {
    expect((await post("/api/tasks", { ...DRAFT, ...more })).status).toBe(400);
  }
  expect((await view()).tasks).toEqual([]);
});

test("keeps what is finished", { tags: ["TASK-12"] }, async () => {
  const [first, second] = [await add(), await add()];
  await patch(`/api/tasks/${first}`, { done: true });
  await patch(`/api/tasks/${second}`, { done: true });
  // With the open ones, it is listed for some days only.
  expect(host.tasks.list().tasks).toHaveLength(2);
  expect(host.tasks.list(Date.now() + WEEK_MS).tasks).toHaveLength(0);
  const finished = await get<Task[]>("/api/tasks/finished");
  expect(finished.map(({ id }) => id).sort()).toEqual([first, second].sort());

  await patch(`/api/tasks/${first}`, { done: false });
  expect((await get<Task[]>("/api/tasks/finished")).map(({ id }) => id)).toEqual([second]);
});

test("takes single days off", { tags: ["TASK-6"] }, async () => {
  const setDayOff = (day: string, off: boolean) => post("/api/tasks/days-off", { day, off });
  await setDayOff("2027-01-15", true);
  await setDayOff("2027-01-14", true);
  await setDayOff("2027-01-14", true);
  expect((await view()).daysOff).toEqual(["2027-01-14", "2027-01-15"]);
  await setDayOff("2027-01-15", false);
  expect((await view()).daysOff).toEqual(["2027-01-14"]);
  expect(azure.requests).toEqual([]);
});
