import { afterEach, expect, test, vi } from "vitest";
import { lookBack, type TriggerHistory } from "../server/week.ts";
import { describeWeek } from "../server/weekText.ts";
import type { ChatSummary, ExpertRequest } from "../shared/chat.ts";
import { addDays, localDay, mondayOf } from "../shared/days.ts";
import type { Task, TaskDraft } from "../shared/tasks.ts";
import type { Triggers } from "../shared/triggers.ts";
import type { Ending, Week } from "../shared/week.ts";
import { addExpert } from "./folders.ts";
import { app, azure, createChat, FIRST, get, ORIGIN, patch, post, put, restartWith, settle, watchUntil } from "./harness.ts";

// What has come of the work in a week. The app puts it together without a model.

afterEach(() => vi.useRealTimers());

const MONDAY = "2027-01-25";
const [TUESDAY, WEDNESDAY, THURSDAY, FRIDAY, SUNDAY] = [1, 2, 3, 4, 6].map((count) => addDays(MONDAY, count)) as [
  ...[string, string, string, string, string],
];
const [LAST_WEEK, LAST_FRIDAY, NEXT_WEEK] = [-7, -3, 7].map((count) => addDays(MONDAY, count)) as [string, string, string];
const at = (day: string, time = "12:00") => new Date(`${day}T${time}:00`).toISOString();

type Facts = {
  chats?: ChatSummary[];
  tasks?: Task[];
  triggers?: TriggerHistory[];
  endings?: Record<string, Ending[]>;
  putAway?: string[];
  now?: string;
};
const look = (monday: string, { chats = [], tasks = [], triggers = [], endings = {}, putAway = [], now = at(FRIDAY, "17:00") }: Facts) =>
  lookBack(monday, {
    ...{ chats, tasks, triggers, now: new Date(now) },
    endingsOf: (id) => endings[id] ?? [],
    isPutAway: (project) => putAway.includes(project),
  });

type Request = Partial<ExpertRequest> & { begun?: string; project?: string; inquiry?: ChatSummary["inquiry"] };
/** A request that was written to last at the given time */
function request(id: string, updatedAt: string, { begun = updatedAt, project, inquiry, ...more }: Request = {}): ChatSummary {
  const state = { state: "done" as const, pullRequests: [], asksBefore: true, approvals: [] };
  return { id, title: id, updatedAt, startedAt: begun, project, inquiry, request: { expert: "stock", ...state, ...more } };
}

function task(id: string, more: Partial<Task> = {}): Task {
  const nothing = { asker: "", due: null, dueTime: null, start: null, day: null, project: null };
  return { id, title: id, minutes: 60, ...nothing, source: "", createdAt: at(MONDAY), doneAt: null, ...more };
}

const daily = (id: string, failed: TriggerHistory["failed"] = []): TriggerHistory => {
  return { id, title: id, expert: "stock", when: { kind: "schedule", time: "07:00", days: [] }, failed };
};
const names = (items: Week["ended"]) => items.map(({ title }) => title);
const reasons = (items: Week["left"]) => items.map(({ title, left }) => [title, left]);

test("tells what has ended from what is left, and why it is", { tags: ["WEEK-1", "WEEK-2"] }, () => {
  const which = { question: "Which day counts?", options: [], reason: "" };
  const chats = [
    request("counted", at(TUESDAY), { conclusion: "12 pears" }),
    request("answered", at(FRIDAY)),
    request("before", at(LAST_FRIDAY)),
    request("working", at(FRIDAY), { state: "working", since: at(FRIDAY, "16:00") }),
    request("in line", at(FRIDAY), { state: "queued" }),
    request("merging", at(THURSDAY), { pullRequests: [{ state: "open" }] as ExpertRequest["pullRequests"] }),
    request("unseen", at(THURSDAY), { unread: true, unopened: true }),
    request("asking", at(WEDNESDAY), { state: "waiting", inquiry: { id: "1", questions: [which], askedAt: "", after: {} } }),
    // What belongs to another request is no work of its own.
    request("part", at(TUESDAY), { helps: "counted" }),
    { id: "talk", title: "talk", updatedAt: at(TUESDAY), startedAt: at(TUESDAY) },
  ];
  const tasks = [
    task("late", { due: THURSDAY }),
    task("for today", { due: FRIDAY }),
    task("someday"),
    task("sent", { doneAt: at(WEDNESDAY), asker: "Kim" }),
  ];
  const week = look(MONDAY, { chats, tasks });
  expect(week).toMatchObject({ monday: MONDAY, isCurrent: true });
  expect(names(week.ended)).toEqual(["answered", "sent", "counted"]);
  expect(week.ended[2]).toMatchObject({ request: "counted", conclusion: "12 pears", endedAt: at(TUESDAY) });
  expect(week.ended[1]).toMatchObject({ task: "sent", asker: "Kim", endedAt: at(WEDNESDAY) });
  expect(reasons(week.left)).toEqual([
    ["asking", "waiting"],
    ["late", "late"],
    ["unseen", "look"],
    ["merging", "pull"],
    ["working", "working"],
    ["in line", "working"],
  ]);
  expect(week.left[0]).toMatchObject({ question: "Which day counts?", since: at(WEDNESDAY) });
  expect(week.left[4]).toMatchObject({ since: at(FRIDAY, "16:00") });
});

test("a project that was put away has nothing left to do", { tags: ["WEEK-2"] }, () => {
  const chats = [
    request("open", at(TUESDAY), { state: "waiting", project: "old" }),
    request("ended", at(TUESDAY), { project: "old" }),
  ];
  const week = look(MONDAY, { chats, putAway: ["old"] });
  expect([names(week.ended), names(week.left)]).toEqual([["ended"], []]);
});

test("an earlier week shows what was left at its end, and what became of it", { tags: ["WEEK-3"] }, () => {
  const chats = [
    request("later", at(TUESDAY), { begun: at(LAST_FRIDAY), conclusion: "Three more" }),
    request("still", at(LAST_FRIDAY), { state: "waiting" }),
    request("new", at(MONDAY), { state: "working" }),
    // Nobody has looked at it to this day.
    request("unseen", at(LAST_FRIDAY), { unread: true, unopened: true }),
    request("ended", at(LAST_FRIDAY)),
  ];
  const tasks = [
    task("sent late", { createdAt: at(LAST_WEEK), due: LAST_FRIDAY, doneAt: at(MONDAY) }),
    task("overdue", { createdAt: at(LAST_WEEK), due: LAST_FRIDAY }),
    task("in time", { createdAt: at(LAST_WEEK), due: TUESDAY, doneAt: at(TUESDAY) }),
    task("not yet there", { due: TUESDAY }),
  ];
  const week = look(LAST_WEEK, { chats, tasks });
  expect(week.isCurrent).toBe(false);
  expect(names(week.ended)).toEqual(["ended"]);
  const left = Object.fromEntries(week.left.map(({ title, left, endedAt }) => [title, left ?? endedAt]));
  expect(left).toEqual({
    still: "waiting",
    overdue: "late",
    unseen: "look",
    later: at(TUESDAY),
    "sent late": at(MONDAY),
  });
  // What is still open comes first.
  expect(names(week.left).slice(0, 3)).toEqual(["still", "overdue", "unseen"]);
  expect(week.left.find(({ title }) => title === "later")).toMatchObject({ conclusion: "Three more" });
});

test("a task that an expert does counts once", { tags: ["WEEK-4"] }, () => {
  const help = (request: string) => ({ help: { request } });
  const chats = [
    request("1", at(TUESDAY), { conclusion: "12 pears", project: "fruit" }),
    request("2", at(WEDNESDAY), { unread: true, unopened: true }),
    request("3", at(THURSDAY), { state: "waiting" }),
    request("4", at(THURSDAY), { state: "working", since: at(THURSDAY) }),
    request("5", at(THURSDAY), { state: "working" }),
  ];
  const tasks = [
    task("count", { ...help("1"), doneAt: at(WEDNESDAY) }),
    task("check", help("2")),
    task("answer", { ...help("3"), due: TUESDAY }),
    task("in progress", help("4")),
    task("too slow", { ...help("5"), due: WEDNESDAY }),
    task("without its request", { ...help("gone"), due: NEXT_WEEK }),
  ];
  const { ended, left } = look(MONDAY, { chats, tasks });
  const item = { title: "count", task: "count", request: "1", expert: "stock", project: "fruit", conclusion: "12 pears" };
  expect(ended).toMatchObject([{ ...item, endedAt: at(WEDNESDAY) }]);
  expect(reasons(left)).toEqual([
    ["answer", "waiting"],
    ["too slow", "late"],
    ["check", "look"],
    ["in progress", "working"],
  ]);
  // Long before the task was done, the request was. The week before the task ended had it left to check.
  const before = { chats: [request("1", at(LAST_FRIDAY))], tasks: [task("count", { ...help("1"), createdAt: at(LAST_WEEK), doneAt: at(MONDAY) })] };
  expect(look(LAST_WEEK, before)).toMatchObject({ ended: [], left: [{ title: "count", endedAt: at(MONDAY) }] });
});

test("a request that goes on stays in the week in which it had ended", { tags: ["WEEK-5"] }, () => {
  const endings = {
    pears: [
      { at: at(LAST_FRIDAY), conclusion: "12 pears", until: at(TUESDAY) },
      { at: at(WEDNESDAY), conclusion: "13 pears", until: at(THURSDAY) },
    ],
  };
  const chats = [request("pears", at(THURSDAY), { begun: at(LAST_WEEK), state: "working", conclusion: "13 pears" })];
  expect(look(LAST_WEEK, { chats, endings })).toMatchObject({ ended: [{ conclusion: "12 pears" }], left: [] });
  expect(look(MONDAY, { chats, endings })).toMatchObject({ ended: [], left: [{ left: "working" }] });
  const now = at(addDays(NEXT_WEEK, 1));
  expect(look(MONDAY, { chats, endings, now })).toMatchObject({ ended: [], left: [{ left: "working", endedAt: null }] });
});

test("what ran by itself is apart, with the runs that could not start", { tags: ["WEEK-6"] }, () => {
  const problem = { code: "trigger-limit" as const, detail: "1" };
  const chats = [
    request("1", at(MONDAY), { trigger: "batch" }),
    request("2", at(TUESDAY), { trigger: "batch", problem: { code: "token-limit", detail: "5000" }, state: "waiting" }),
    request("3", at(WEDNESDAY), { trigger: "batch", state: "waiting" }),
    request("4", at(FRIDAY), { trigger: "batch", state: "working" }),
    request("5", at(LAST_FRIDAY), { trigger: "batch", stopped: true }),
    request("6", at(MONDAY), { trigger: "gone" }),
  ];
  const triggers = [daily("batch", [{ at: at(THURSDAY), problem }, { at: at(LAST_WEEK), problem }]), daily("never ran")];
  const week = look(MONDAY, { chats, triggers });
  expect(week.ended).toEqual([]);
  // Only what needs the user is told apart from the runs.
  expect(reasons(week.left)).toEqual([["3", "waiting"]]);
  expect(week.automatic.map(({ id, runs }) => [id, runs.map(({ state }) => state)])).toEqual([
    ["batch", ["done", "stopped", "waiting", "stopped", "working"]],
    ["gone", ["done"]],
  ]);
  expect(week.automatic[0]!.runs[3]).toEqual({ at: at(THURSDAY), problem, state: "stopped" });
  expect(week.automatic[1]).toMatchObject({ title: "6", expert: "stock" });
  const before = look(LAST_WEEK, { chats, triggers });
  expect(before.automatic.map(({ runs }) => runs.map(({ state }) => state))).toEqual([["stopped", "stopped"]]);
});

test("the model gets a line for each thing", { tags: ["WEEK-8"] }, () => {
  const chats = [
    request("pears-12345678", at(TUESDAY), { conclusion: "12\npears", project: "fruit" }),
    request("asking", at(WEDNESDAY), { state: "waiting", expert: null }),
    request("1", at(MONDAY), { trigger: "batch" }),
    request("2", at(TUESDAY), { trigger: "batch", problem: { code: "token-limit", detail: "5000" } }),
    request("3", at(WEDNESDAY), { trigger: "batch", stopped: true }),
  ];
  const tasks = [task("prices", { doneAt: at(MONDAY), asker: "Kim" }), task("curve", { due: THURSDAY, asker: "Sato" })];
  const week = look(MONDAY, { chats, tasks, triggers: [daily("batch")] });
  const projects = new Map([["fruit", "Fruit"]]);
  expect(describeWeek(week, { words: "", projects }).split("\n")).toEqual([
    `Week from ${MONDAY} to ${SUNDAY}, which isn't over yet`,
    "Ended (2):",
    `pears-12345678 | stock (12345678) | Fruit | ended ${TUESDAY} | 12 pears`,
    `prices | the user alone | asked by Kim | ended ${MONDAY}`,
    "Left now (2):",
    "asking | you (asking) | waits for the user",
    `curve | the user alone | asked by Sato | overdue, was due ${THURSDAY}`,
    "Automatic work (1):",
    expect.stringMatching(new RegExp(`^batch \\| stock \\| ran 3 times \\| stopped ${TUESDAY}: .*5,?000.* \\| stopped ${WEDNESDAY}: by the user$`)),
  ]);
  const kim = describeWeek(week, { words: "kim", projects }).split("\n");
  expect(kim.slice(1)).toEqual(["Ended (1):", `prices | the user alone | asked by Kim | ended ${MONDAY}`]);
  expect(describeWeek(week, { words: "plums", projects })).toContain("Nothing found");
  const many = Array.from({ length: 65 }, (_, count) => task(`Task ${count}`, { doneAt: at(MONDAY) }));
  const long = describeWeek(look(MONDAY, { tasks: many, now: at(NEXT_WEEK) }), { words: "", projects }).split("\n");
  expect(long.slice(0, 2)).toEqual([`Week from ${MONDAY} to ${SUNDAY}`, "Ended (65, 60 of them here):"]);
  expect(long).toHaveLength(62);
});

/** Has the app be at that time. The SDKs take the time of a message from the computer. */
const setClock = (now: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
const THIS_MONDAY = mondayOf(localDay(new Date()));
const weekOf = (day: string) => get<Week>(`/api/week?day=${day}`);

async function say(id: string, text: string): Promise<void> {
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  await watchUntil(id, ({ running, messages }) => !running && messages.at(-1)?.role === "assistant" && messages.at(-2)?.text === text);
  await settle();
}

test("the app keeps when a request ended, also when it goes on", { tags: ["WEEK-1", "WEEK-5"] }, async () => {
  addExpert("stock", "Stock");
  const finish = (by: string, conclusion: string) => ({ by, name: "finish_request", args: { conclusion } });
  await restartWith({ words: ["ok"], calls: [finish("Count the pears", "12 pears"), finish("And the new ones", "15 pears")] });
  setClock(at(addDays(THIS_MONDAY, 6)));
  const id = await createChat({ expert: "stock" });
  await say(id, "Count the pears");
  const before = azure.requests.length;
  const ending = { request: id, expert: "stock", conclusion: "12 pears", endedAt: expect.any(String) };
  await expect.poll(async () => (await weekOf(THIS_MONDAY)).ended).toMatchObject([ending]);

  const next = addDays(THIS_MONDAY, 7);
  setClock(at(next));
  await say(id, "And the new ones");
  await expect.poll(async () => (await weekOf(next)).ended).toMatchObject([{ ...ending, conclusion: "15 pears" }]);
  // Any day of the week will do. What it had then doesn't change any more, also after a restart.
  await restartWith({ words: ["ok"] });
  expect((await weekOf(addDays(THIS_MONDAY, 6))).ended).toMatchObject([ending]);
  expect(before).toBeGreaterThan(0);

  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE", headers: { origin: ORIGIN } });
  for (const monday of [THIS_MONDAY, next]) expect(await weekOf(monday)).toMatchObject({ ended: [], left: [] });
  expect((await app.request(`${ORIGIN}/api/week?day=soon`)).status).toBe(400);
});

test("the app keeps why automatic work could not start", { tags: ["WEEK-6", "AUTO-6"] }, async () => {
  addExpert("stock", "Stock");
  const when = { kind: "schedule", time: "12:00", days: [] };
  const draft = { expert: "stock", title: "Count", message: "Count the apples", when, enabled: true, maxTokens: 200_000, maxRunsPerDay: 1 };
  setClock(at(THIS_MONDAY));
  await post("/api/triggers", draft);
  const [{ id }] = (await get<Triggers>("/api/triggers")).triggers as [Triggers["triggers"][number]];
  await put(`/api/triggers/${id}`, { ...draft, expert: "nobody" });
  const runNow = () => post(`/api/triggers/${id}/run`, {});
  await runNow();
  setClock(at(addDays(THIS_MONDAY, 1)));
  await runNow();
  // Once a day is enough for the same reason.
  await runNow();
  const { automatic } = await weekOf(THIS_MONDAY);
  expect(automatic).toMatchObject([{ id, title: "Count" }]);
  const seen = automatic[0]!.runs.map(({ at, state, problem }) => [localDay(new Date(at)), state, !!problem]);
  expect(seen).toContainEqual([THIS_MONDAY, "stopped", true]);
  expect(new Set(seen.map(([day]) => day))).toEqual(new Set([THIS_MONDAY, addDays(THIS_MONDAY, 1)]));
  // The list of automatic work goes without them.
  expect((await get<Triggers>("/api/triggers")).triggers[0]).not.toHaveProperty("failed");
});

test("tsukibito looks up a week, and an expert can't", { tags: ["WEEK-8", "REQ-4"] }, async () => {
  addExpert("stock", "Stock");
  const today = localDay(new Date());
  const draft: TaskDraft = { title: "Send the prices", asker: "Kim", due: null, dueTime: null, minutes: 30, start: null, day: null, project: null, source: "" };
  const { id } = (await (await post("/api/tasks", draft)).json()) as { id: string };
  await patch(`/api/tasks/${id}`, { done: true });
  const project = ((await (await post("/api/projects", { name: "Fruit" })).json()) as { id: string }).id;
  await post("/api/tasks", { ...draft, title: "Weigh the plums", project, due: addDays(today, -1) });
  const find = (by: string, week: string) => ({ by, name: "find_requests", args: { words: "", week } });
  await restartWith({
    words: ["ok"],
    calls: [find("What came of it?", today), find("And of that week?", "last week"), find("In this project?", today), find("Mine?", today)],
  });
  const heard = () => JSON.stringify(azure.requests.at(-1)!.body);
  await say(await createChat(), "What came of it?");
  expect(heard()).toContain(`Send the prices | the user alone | asked by Kim | ended ${today}`);
  expect(heard()).toContain("Weigh the plums | the user alone | asked by Kim | Fruit | overdue");
  await say(await createChat(), "And of that week?");
  expect(heard()).toContain("has to be a day such as");
  await say(await createChat({ project }), "In this project?");
  expect(heard()).toContain("Weigh the plums");
  expect(heard()).not.toContain("Send the prices");
  await say(await createChat({ expert: "stock" }), "Mine?");
  expect(heard()).not.toContain("Send the prices");
});
