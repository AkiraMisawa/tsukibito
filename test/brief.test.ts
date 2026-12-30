import { afterEach, expect, test, vi } from "vitest";
import { briefParts, composeBrief, weekToTell, type Brief } from "../shared/brief.ts";
import type { Meeting } from "../shared/calendar.ts";
import type { ChatSummary, ExpertRequest, Message } from "../shared/chat.ts";
import { addDays, localDay, mondayOf, toMinutes } from "../shared/days.ts";
import type { Situation, Workday } from "../shared/plan.ts";
import type { Task, TaskDraft } from "../shared/tasks.ts";
import { addExpert } from "./folders.ts";
import { azure, changeSetting, createChat, FIRST, host, post, restartWith, settle, watchUntil } from "./harness.ts";

// What tsukibito tells at the beginning of a day. The app puts it together without a model.

afterEach(() => vi.useRealTimers());

const [MONDAY, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY] = [0, 1, 2, 3, 4].map((count) => addDays("2027-01-11", count)) as [
  ...[string, string, string, string, string],
];
/** Seven hours: 9 to 12 and 13 to 17 */
const WORKDAY: Workday = {
  ...{ start: "09:00", end: "17:00", breakStart: "12:00", breakEnd: "13:00" },
  ...{ days: [1, 2, 3, 4, 5], buffer: 0 },
};
const at = (day: string, time: string) => new Date(`${day}T${time}:00`);

type Facts = { chats?: ChatSummary[]; tasks?: Task[]; parts?: Brief["parts"]; lastWeek?: Brief["lastWeek"] } & Partial<Situation>;
const compose = ({ chats = [], tasks = [], parts = [...briefParts], lastWeek, ...more }: Facts) =>
  composeBrief({ chats, tasks, parts, lastWeek: lastWeek ?? null, situation: { workday: WORKDAY, meetings: [], daysOff: [], now: at(MONDAY, "08:00"), ...more } });

function task(title: string, hours: number, more: Partial<Task> = {}): Task {
  const nothing = { asker: "", due: null, dueTime: null, start: null, day: null, project: null };
  return { id: title, title, minutes: hours * 60, ...nothing, source: "", createdAt: "", doneAt: null, ...more };
}

function request(id: string, state: ExpertRequest["state"], more: Partial<ExpertRequest> = {}): ChatSummary {
  const updatedAt = at("2027-01-08", "17:30").toISOString();
  return {
    ...{ id, title: id, updatedAt, startedAt: updatedAt },
    request: { expert: "stock", state, pullRequests: [], asksBefore: true, approvals: [], ...more },
  };
}

function meeting(day: string, from: string, to: string, more: Partial<Meeting> = {}): Meeting {
  return { day, from: toMinutes(from), to: toMinutes(to), title: "Review", allDay: false, busy: true, ...more };
}

test("says what waits, what has ended and what is in progress", { tags: ["BRIEF-1"] }, () => {
  const inquiry = { id: "which", questions: [], askedAt: "", after: {} };
  const own: ChatSummary = { ...{ id: "own", title: "", updatedAt: "", startedAt: "" }, inquiry };
  const chats = [
    request("reply", "waiting"),
    { ...request("choice", "waiting"), inquiry: { ...inquiry, id: "day" } },
    own,
    { ...own, id: "silent", inquiry: undefined },
    request("working", "working"),
    request("queued", "queued"),
    request("unseen", "done", { unread: true }),
    request("seen", "done"),
    // What somebody helps with is told by whoever is in charge.
    request("help", "waiting", { helps: "working" }),
    request("helped", "done", { helps: "working", unread: true }),
  ];
  expect(compose({ chats })).toMatchObject({
    at: at(MONDAY, "08:00").toISOString(),
    decisions: ["reply", "choice", "own"],
    inquiries: ["day", "which"],
    working: ["working", "queued"],
    ended: ["unseen"],
  });
});

test("says what is planned and what is overdue", { tags: ["BRIEF-1"] }, () => {
  const tasks = [
    task("Count", 2, { due: MONDAY }),
    task("Overdue", 1, { due: "2027-01-08" }),
    task("Done", 1, { due: "2027-01-08", doneAt: "2027-01-08" }),
    task("Later", 9, { due: FRIDAY, start: TUESDAY }),
  ];
  const meetings = [
    meeting(MONDAY, "14:00", "15:00", { title: "Second" }),
    meeting(MONDAY, "10:00", "10:30", { title: "First" }),
    meeting(MONDAY, "07:00", "07:30", { title: "Over" }),
    meeting(MONDAY, "09:00", "09:30", { title: "Free", busy: false }),
    meeting(MONDAY, "00:00", "24:00", { title: "Whole day", allDay: true, busy: false }),
    meeting(TUESDAY, "09:00", "10:00"),
  ];
  const brief = compose({ tasks, meetings });
  expect(brief.overdue).toEqual(["Overdue"]);
  expect(brief.meetings).toEqual({ count: 2, first: { title: "First", from: 600 } });
  expect(brief.tasks).toEqual({ count: 2, end: toMinutes("13:30") });
  expect(brief).toMatchObject({ shortage: null, canWait: null });
  expect(compose({})).toMatchObject({ meetings: null, tasks: null, overdue: [] });
});

test("names the shortest task that makes room for the rest", { tags: ["BRIEF-4"] }, () => {
  const report = task("Report", 5, { due: MONDAY });
  const short = task("Short", 1, { due: MONDAY });
  const slides = task("Slides", 3, { due: MONDAY });
  const long = task("Long", 4, { due: MONDAY });
  // Two hours are missing. The short one isn't enough.
  const brief = compose({ tasks: [report, short, slides] });
  expect(brief.shortage).toMatchObject({ due: MONDAY, minutes: 120 });
  expect(brief.canWait).toEqual({ task: "Slides", day: TUESDAY });
  expect(compose({ tasks: [report, short, slides], daysOff: [TUESDAY] }).canWait).toEqual({ task: "Slides", day: WEDNESDAY });
  // None is enough by itself, or the next day has no room for it either.
  expect(compose({ tasks: [report, slides, long, short] }).canWait).toBeNull();
  const full = task("Full", 7, { due: TUESDAY, start: TUESDAY });
  expect(compose({ tasks: [report, short, slides, full] }).canWait).toBeNull();
  // Whoever named a time needs it by then. What an expert does takes no time of the user.
  const fixed = [report, short].map((one) => ({ ...one, dueTime: "17:00" }));
  const help = { expert: "stock", request: "id", minutes: null, reply: null } as unknown as Task["help"];
  expect(compose({ tasks: [...fixed, { ...slides, help }] }).canWait).toBeNull();
  // What is late already doesn't wait longer.
  expect(compose({ tasks: [...fixed, { ...slides, due: "2027-01-08" }] }).canWait).toBeNull();
  expect(compose({ tasks: [report, slides], now: at(THURSDAY, "08:00") }).canWait).toBeNull();
});

/** Has the server be at 8:00 so many days after the next Monday. */
function pass(days: number): string {
  const day = addDays(mondayOf(localDay(new Date())), days);
  vi.useFakeTimers({ toFake: ["Date"], now: at(day, "08:00") });
  return day;
}

const add = (title: string, more: Partial<TaskDraft> = {}) =>
  host.tasks.add({
    ...{ title, asker: "", due: null, dueTime: null, minutes: 60, start: null, day: null, project: null, source: "" },
    ...more,
  });
const goOn = () => createChat({ ongoing: true });
const lastBody = () => JSON.stringify(azure.requests.at(-1)!.body);
const briefIn = (messages: Message[]) => messages.flatMap(({ role, brief }) => (role === "brief" ? [brief!] : []));

async function talk(id: string, text: string): Promise<Message[]> {
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.at(-1)?.role === "assistant");
  await settle();
  return (await watchUntil(id, () => true)).before;
}

test("looks back on the first working day of a week", { tags: ["BRIEF-8"] }, () => {
  const situation = (day: string, daysOff: string[] = []) => ({ workday: WORKDAY, meetings: [], daysOff, now: at(day, "08:30") });
  const before = addDays(MONDAY, -7);
  expect(weekToTell(situation(MONDAY))).toBe(before);
  for (const day of [TUESDAY, FRIDAY, addDays(MONDAY, 5)]) expect(weekToTell(situation(day))).toBeNull();
  // After a holiday it is the next day that begins the week.
  expect(weekToTell(situation(MONDAY, [MONDAY]))).toBeNull();
  expect(weekToTell(situation(TUESDAY, [MONDAY]))).toBe(before);
});

test("stays as it was with the first message of the day", { tags: ["BRIEF-1", "BRIEF-2", "BRIEF-8"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["Noted"] });
  const wait = await createChat({ expert: "stock" });
  await talk(wait, "Which boxes?");
  const monday = pass(7);
  const count = add("Count the\npears", { due: monday, minutes: 600 });
  const before = azure.requests.length;
  const first = await goOn();
  expect(azure.requests).toHaveLength(before);

  const [brief, ...others] = briefIn(await talk(first, "Good morning"));
  expect(others).toEqual([]);
  expect(brief).toMatchObject({ decisions: [wait], shortage: { due: monday }, parts: briefParts });
  expect(new Date(brief!.at).getHours()).toBe(8);
  const week = `Last week, from ${addDays(monday, -7)}: 0 ended, 1 left at its end, 0 automatic runs`;
  for (const text of ["the app has told the user", week, "Which boxes?", `(${wait})`, "minutes are missing until"]) {
    expect(lastBody()).toContain(text);
  }

  // It says the same later on, and only once a day.
  host.tasks.change(count, { done: true });
  expect(briefIn((await watchUntil(first, () => true)).before)).toEqual([brief]);
  const topic = await goOn();
  const said = briefIn(await talk(topic, "Something else"));
  expect(said).toEqual([brief]);
  expect(lastBody()).not.toContain("the app has told the user");
  await restartWith({ words: ["Noted"] });
  expect(briefIn((await watchUntil(topic, () => true)).before)).toEqual([brief]);

  // On the next day it is another one.
  pass(1);
  const [last] = briefIn(await talk(await goOn(), "And now?"));
  expect(last).toMatchObject({ shortage: null, decisions: [wait], lastWeek: null });
});

test("isn't lost with a first message that didn't get there", { tags: ["BRIEF-2"] }, async () => {
  pass(7);
  add("Count the pears");
  await goOn();
  host.tasks.change(add("Count the apples"), { done: true });
  const [brief, ...others] = briefIn(await talk(await goOn(), "Good morning"));
  expect(others).toEqual([]);
  expect(brief!.tasks).toMatchObject({ count: 1 });
});

test("has only what the user has chosen", { tags: ["BRIEF-7"] }, async () => {
  await changeSetting(["brief", "parts"], ["today"]);
  const day = pass(7);
  add("Count the pears", { due: day, minutes: 600 });
  const [brief] = briefIn(await talk(await goOn(), "Good morning"));
  expect(brief!.parts).toEqual(["today"]);
  expect(lastBody()).toContain("1 tasks, until");
  expect(lastBody()).not.toContain("minutes are missing");
  expect(lastBody()).not.toContain("Last week");
});
