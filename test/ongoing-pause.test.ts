import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { Engines } from "../server/engines.ts";
import type { ChatSummary, Message } from "../shared/chat.ts";
import { addDays, localDay } from "../shared/days.ts";
import type { Call } from "./fake-azure.ts";
import { addExpert } from "./folders.ts";
import { app, azure, createChat, desktop, FIRST, get, ORIGIN, post, put, restartWith, settle, watchUntil } from "./harness.ts";
import { openView } from "./view.ts";
import { startSite } from "./web-site.ts";

// The conversation with tsukibito goes on in another part after a pause, without the user noticing it.

const LONG = { words: ["Noted"], tokens: 30_000 };
const today = localDay(new Date());

/** Has it be so many minutes after nine, today or some days later. */
const setTime = (minutes: number, days = 0) =>
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${addDays(today, days)}T09:00:00`).getTime() + minutes * 60_000 });

beforeEach(() => void setTime(0));
afterEach(() => vi.useRealTimers());

const goOn = () => createChat({ ongoing: true });
const roles = (messages: Message[]) => messages.map(({ role }) => role);
const lastBody = () => JSON.stringify(azure.requests.at(-1)!.body);
const send = (id: string, text: string, more: object = {}) =>
  post(`/api/chats/${id}/messages`, { text, model: FIRST, ...more });

/** Returns the conversation that the message has gone to, once the reply is complete. */
async function say(chat: string, text: string, more?: object): Promise<string> {
  const answer = await (await send(chat, text, more)).json();
  expect(answer).toEqual({ id: expect.any(String) });
  const { id } = answer;
  await watchUntil(id, (s) => !s.running && s.messages.at(-1)?.role !== "user");
  await settle();
  return id;
}

/** Ids of the conversations that are one for the user, in the order of their numbers. The current one has a star. */
async function parts(): Promise<string[]> {
  const chats = (await get<ChatSummary[]>("/api/chats")).filter(({ part }) => part);
  chats.sort((a, b) => a.part!.number - b.part!.number || Date.parse(a.startedAt) - Date.parse(b.startedAt));
  return chats.map(({ id, part }) => `${part!.number}${part!.isCurrent ? "*" : ""} ${id}`);
}

test("a long conversation goes on with an extract after a pause", { tags: ["CHAT-20", "CHAT-16"] }, async () => {
  await restartWith(LONG);
  const first = await goOn();
  expect(await say(first, "The limit is 40 boxes")).toBe(first);
  setTime(29);
  expect(await say(first, "Kim wants to know it by noon")).toBe(first);
  // Since the last reply
  setTime(58);
  expect(await say(first, "Tell Kim")).toBe(first);

  setTime(88);
  const second = await say(first, "And now?");
  expect(second).not.toBe(first);
  const { input } = azure.requests.at(-1)!.body as { input: { role?: string }[] };
  expect(input.filter(({ role }) => role === "assistant")).toEqual([]);
  for (const text of [first, "The limit is 40 boxes", "Tell Kim", "Noted", "goes on after a pause"]) {
    expect(lastBody()).toContain(text);
  }
  // For the user, it is one conversation without a line in between.
  const said = ["user", "assistant"];
  const { before, messages } = await watchUntil(second, () => true);
  expect(roles(before)).toEqual(["part", "brief", ...said, ...said, ...said]);
  expect(messages.map(({ text }) => text)).toEqual(["And now?", "Noted"]);
  expect(await parts()).toEqual([`0 ${first}`, `0* ${second}`]);

  // The extract isn't sent again within the part, and the next one is about both.
  await say(second, "Thanks");
  expect(lastBody().match(/goes on after a pause/g)).toHaveLength(1);
  setTime(200);
  const third = await say(second, "Back again");
  for (const text of [first, second, "The limit is 40 boxes", "Thanks"]) expect(lastBody()).toContain(text);
  expect(roles(await get(`/api/chats/${second}/part`))).toHaveLength(2 + 6 * said.length);

  // So is that of the next day, and another topic begins without any.
  setTime(0, 1);
  const fourth = await goOn();
  await say(fourth, "Good morning");
  for (const text of [first, third, "The limit is 40 boxes", "Back again"]) expect(lastBody()).toContain(text);
  const topic = await goOn();
  await say(topic, "Something else");
  expect(lastBody()).not.toContain("40 boxes");
  expect(await parts()).toEqual([`0 ${first}`, `0 ${second}`, `0 ${third}`, `3 ${fourth}`, `4* ${topic}`]);
});

test("a short conversation is sent whole after a pause", { tags: ["CHAT-20"] }, async () => {
  await restartWith({ ...LONG, tokens: 2000 });
  const id = await goOn();
  await say(id, "The limit is 40 boxes");
  setTime(300);
  expect(await say(id, "And now?")).toBe(id);
  expect(lastBody()).not.toContain("goes on after a pause");
});

test("a pause also counts when the app was closed, and files stay at hand", { tags: ["CHAT-20", "CHAT-16"] }, async () => {
  await restartWith(LONG);
  const first = await goOn();
  const files = [{ name: "count.csv", data: Buffer.from("pears,12").toString("base64") }];
  await say(first, "Look at this", { files });
  setTime(60);
  await restartWith({ ...LONG, calls: [{ name: "read_attachment", args: { name: "count.csv" } }] });
  expect(await say(first, "How many pears?")).not.toBe(first);
  expect(lastBody()).toContain("pears,12");
});

test("two messages at once go to the same place", { tags: ["CHAT-20"] }, async () => {
  await restartWith(LONG);
  const first = await goOn();
  await say(first, "One");
  setTime(60);
  const ids = await Promise.all(["Two", "Three"].map((text) => say(first, text)));
  expect(new Set(ids).size).toBe(1);
  expect(await parts()).toEqual([`0 ${first}`, `0* ${ids[0]}`]);
});

test("nothing is lost if the conversation can't go on", { tags: ["CHAT-20"] }, async () => {
  await restartWith(LONG);
  const first = await goOn();
  await say(first, "One");
  setTime(60);
  const begun = Promise.withResolvers<void>();
  const result = Promise.withResolvers<never>();
  const spy = vi.spyOn(Engines.prototype, "create").mockImplementationOnce(() => {
    begun.resolve();
    return result.promise;
  });
  onTestFinished(() => spy.mockRestore());
  const sending = send(first, "Two");
  await begun.promise;
  // Until the message is there, the screen stays where it is.
  expect(await parts()).toEqual([`0* ${first}`]);
  result.reject(new Error("No room"));
  expect((await sending).status).toBe(500);
  expect(await parts()).toEqual([`0* ${first}`]);

  const second = await say(first, "Two");
  expect(lastBody()).toContain("goes on after a pause");
  expect(await parts()).toEqual([`0 ${first}`, `0* ${second}`]);
});

test("what the user allows for a conversation still counts after a pause", { tags: ["CHAT-20"] }, async () => {
  const { address } = await startSite();
  const fetch: Call = { name: "web_fetch", args: { url: `${address}/days` } };
  await restartWith({ ...LONG, calls: [fetch] });
  const first = await goOn();
  await send(first, "Look it up");
  const { approvals } = await watchUntil(first, (s) => s.approvals.length > 0);
  await post(`/api/chats/${first}/approvals/${approvals[0]!.id}`, { decision: "session" });
  await settle();
  setTime(60);
  await restartWith({ ...LONG, calls: [fetch] });
  // It would wait for an answer otherwise.
  expect(await say(first, "Once more")).not.toBe(first);
});

test("a day is deleted or moved with all of its parts", { tags: ["CHAT-19", "CHAT-20"] }, async () => {
  addExpert("stock", "Stock");
  const ask = { by: "ask_expert", name: "ask_expert", args: { expert: "stock", title: "Count", message: "Count" } };
  const finish = { by: "Instructions for stock", name: "finish_request", args: { conclusion: "12 pears" } };
  await restartWith(LONG);
  const before = await goOn();
  await say(before, "The day before");
  const days = [];
  for (const day of [1, 2]) {
    setTime(0, day);
    await restartWith({ ...LONG, calls: [ask, finish] });
    const first = await say(await goOn(), "Count the pears");
    setTime(60, day);
    days.push([first, await say(first, "And now?")]);
  }
  const [moved, deleted] = days as [string[], string[]];
  await app.request(`${ORIGIN}/api/chats/${deleted[1]}`, { method: "DELETE" });
  expect(await parts()).toEqual([`0 ${before}`, ...moved.map((id) => `1 ${id}`)]);

  const { id: project } = await (await post("/api/projects", { name: "Move" })).json();
  await put(`/api/projects/${project}`, { experts: ["stock"] });
  expect((await put(`/api/chats/${moved[1]}/project`, { project })).status).toBe(204);
  expect(await parts()).toEqual([`0 ${before}`]);
  const chats = await get<ChatSummary[]>("/api/chats");
  const inProject = chats.filter((chat) => chat.project === project).map(({ id }) => id);
  expect(inProject).toHaveLength(3);
  expect(inProject).toEqual(expect.arrayContaining(moved));
});

test("the model gets everything while it waits for an answer", { tags: ["CHAT-20"] }, async () => {
  addExpert("stock", "Stock");
  const args = { expert: "stock", title: "Count", message: "Count", follow_up: true };
  await restartWith({ ...LONG, calls: [{ by: "ask_expert", name: "ask_expert", args }] });
  const first = await goOn();
  await say(first, "Count the pears and tell Kim");
  setTime(60);
  // The expert has ended its reply without a conclusion.
  expect(await say(first, "How far is it?")).toBe(first);
  const { id } = (await get<ChatSummary[]>("/api/chats")).find(({ request }) => request)!;
  await post(`/api/chats/${id}/finish`, {});
  await settle();
  setTime(120);
  const second = await say(first, "And now?");
  expect(second).not.toBe(first);

  const options = [{ label: "Today", recommended: true }, { label: "Tomorrow" }];
  const question = { question: "When shall I tell Kim?", options, reason: "It is urgent." };
  await restartWith({ ...LONG, calls: [{ name: "ask_for_decision", args: { questions: [question] } }] });
  await say(second, "Tell Kim");
  setTime(180);
  expect(await say(second, "Wait")).toBe(second);
});

test("the model gets everything while a page is open", { tags: ["CHAT-20"] }, async () => {
  const { address } = await startSite();
  desktop.openView = openView;
  // The browser waits until pages are quiet, for which the time has to pass.
  vi.useRealTimers();
  await restartWith({ ...LONG, calls: [{ name: "use_browser", args: { steps: [`open ${address}`] } }] });
  const id = await goOn();
  await send(id, "Open it");
  const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "once" });
  await settle();
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 60 * 60_000 });
  expect(await say(id, "What does it say?")).toBe(id);
});
