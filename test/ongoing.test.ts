import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ChatState, ChatSummary, Message } from "../shared/chat.ts";
import { localDay } from "../shared/days.ts";
import { addExpert } from "./folders.ts";
import { app, azure, createChat, FIRST, get, home, ORIGIN, post, put, restartWith, settle, watchUntil } from "./harness.ts";

// The conversation with tsukibito that goes on from day to day. The SDK has one for each part of it.

const DAY_MS = 24 * 60 * 60_000;
const finish = { by: "Instructions for stock", name: "finish_request", args: { conclusion: "12 pears" } };
const ask = (title: string) => ({
  by: "ask_expert",
  name: "ask_expert",
  args: { expert: "stock", title, message: `Please: ${title}` },
});

beforeEach(() => addExpert("stock", "Stock"));
afterEach(() => vi.useRealTimers());

const addProject = async () => (await (await post("/api/projects", { name: "Move" })).json()).id as string;
const goOn = () => createChat({ ongoing: true });
const nextDay = () => vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + DAY_MS });
const roles = (messages: Message[]) => messages.map(({ role }) => role);
const parts = async () => {
  const chats = await get<ChatSummary[]>("/api/chats");
  const found = chats.filter(({ part }) => part).sort((a, b) => a.part!.number - b.part!.number);
  return found.map(({ id, part }) => [id, part!.isCurrent]);
};
const titles = ({ queue }: ChatState) => queue.flatMap(({ results = [] }) => results.map(({ title }) => title));
const lastBody = () => JSON.stringify(azure.requests.at(-1)!.body);

async function talk(id: string, text: string): Promise<ChatState> {
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.at(-1)?.role !== "user");
  await settle();
  return watchUntil(id, () => true);
}

test("goes on in another part on the next day", { tags: ["CHAT-15", "CHAT-16"] }, async () => {
  await restartWith({ words: ["Noted"] });
  const first = await goOn();
  expect(roles((await watchUntil(first, () => true)).before)).toEqual(["part", "brief"]);
  const today = localDay(new Date());
  await talk(first, "The limit is 40 boxes");
  expect(lastBody()).not.toContain("goes on from day to day");
  expect(await parts()).toEqual([[first, true]]);

  nextDay();
  expect(await parts()).toEqual([[first, false]]);
  const second = await goOn();
  const { before } = await talk(second, "And now?");
  expect(await parts()).toEqual([[first, false], [second, true]]);
  expect(roles(before)).toEqual(["part", "brief", "user", "assistant", "part", "brief"]);
  expect([before[0]!.text, before[4]!.text]).toEqual([today, localDay(new Date())]);
  expect(before[2]).toMatchObject({ text: "The limit is 40 boxes", by: { expert: null, request: first } });
  // The model gets an extract with the first message, and no message of the day before.
  const { input } = azure.requests.at(-1)!.body as { input: { role?: string }[] };
  expect(input.filter(({ role }) => role === "assistant")).toEqual([]);
  expect(lastBody()).toContain("goes on from day to day");
  for (const text of [first, "The limit is 40 boxes", "Noted"]) expect(lastBody()).toContain(text);

  const titles = (await get<ChatSummary[]>("/api/chats")).map(({ title }) => title);
  expect(titles).toEqual(["And now?", "The limit is 40 boxes"]);

  // Not again on the day after, which gets that of the second one.
  nextDay();
  await talk(await goOn(), "Good morning");
  expect(lastBody()).toContain("And now?");
  expect(lastBody()).not.toContain("40 boxes");
  expect(roles(await get<Message[]>(`/api/chats/${first}/part`))).toEqual(["part", "brief", "user", "assistant"]);
});

test("a long day is cut for the model", { tags: ["CHAT-16"] }, async () => {
  const first = await goOn();
  await talk(first, "pear ".repeat(3000));
  nextDay();
  await talk(await goOn(), "Good morning");
  const text = lastBody();
  expect(text).toContain("characters left out. read_request has them");
  expect(text.match(/pear /g)!.length).toBeLessThan(700);
});

test("another topic of the same day begins without the one before", { tags: ["CHAT-16", "CHAT-17"] }, async () => {
  const first = await goOn();
  await talk(first, "The limit is 40 boxes");
  const second = await goOn();
  const { before } = await talk(second, "Something else");
  expect(lastBody()).not.toContain("40 boxes");
  // The day has its brief already.
  expect(before.at(-1)).toMatchObject({ role: "part", text: "" });
  expect(await parts()).toEqual([[first, false], [second, true]]);

  // What nobody has written to is no part of it.
  const unused = await goOn();
  const third = await goOn();
  const { before: last } = await talk(third, "A third topic");
  expect(last.map(({ by }) => by?.request)).toEqual([undefined, second, second, undefined]);
  expect((await app.request(`${ORIGIN}/api/chats/${unused}/part`)).status).toBe(404);
  // It stays after a restart.
  await restartWith({ words: ["ok"] });
  expect(await parts()).toEqual([[first, false], [second, false], [third, true]]);
});

test("belongs to nobody else", { tags: ["CHAT-15"] }, async () => {
  const project = await addProject();
  for (const options of [{ expert: "stock" }, { project }]) {
    expect((await post("/api/chats", { model: FIRST, ongoing: true, ...options })).status).toBe(400);
  }
  // A conversation in a project, or with an expert, is none of its parts.
  await talk(await createChat({ project }), "Hello");
  expect(await parts()).toEqual([]);
  expect((await app.request(`${ORIGIN}/api/chats/none/part`)).status).toBe(404);
});

test("what an expert has answered is told where the conversation goes on", { tags: ["CHAT-18"] }, async () => {
  await restartWith({ words: ["ok"], calls: [ask("Count"), finish] });
  const first = await goOn();
  expect(titles(await talk(first, "Count the pears"))).toEqual(["Count"]);
  nextDay();
  const second = await goOn();
  expect(titles(await watchUntil(second, () => true))).toEqual(["Count"]);
  expect(titles(await watchUntil(first, () => true))).toEqual([]);
  await talk(second, "And?");
  expect(lastBody()).toMatch(/<answer request=[^>]*title=\\?"Count/);
});

test("an expert who is at work answers where the conversation goes on", { tags: ["CHAT-18"] }, async () => {
  const path = join(home, "experts/stock/knowledge/pears.md");
  const write = { by: finish.by, name: "create", args: { path, file_text: "12 pears" } };
  await restartWith({ words: ["ok"], calls: [ask("Count"), write, finish] });
  const first = await goOn();
  await post(`/api/chats/${first}/messages`, { text: "Count the pears", model: FIRST });
  await watchUntil(first, (s) => !s.running && s.messages.at(-1)?.role === "assistant");
  // It waits for the user until then.
  const asking = async () => (await get<ChatSummary[]>("/api/chats")).find(({ request }) => request?.approvals.length);
  await expect.poll(asking).toBeDefined();
  const { id, request } = (await asking())!;
  nextDay();
  const second = await goOn();
  await post(`/api/chats/${id}/approvals/${request!.approvals[0]!.id}`, { decision: "once" });
  await settle();
  expect(titles(await watchUntil(second, () => true))).toEqual(["Count"]);
});

test("a part that is deleted takes only what was asked in it along", { tags: ["CHAT-19"] }, async () => {
  await restartWith({ words: ["ok"], calls: [ask("Count"), finish] });
  const first = await goOn();
  await talk(first, "Count the pears");
  nextDay();
  const second = await goOn();
  await talk(second, "Good morning");
  // Its answer has been told. The next one hasn't.
  await restartWith({ words: ["ok"], calls: [ask("Weigh"), finish] });
  const third = await goOn();
  await talk(third, "Weigh the pears");
  const fourth = await goOn();
  await talk(fourth, "ok");
  await app.request(`${ORIGIN}/api/chats/${fourth}`, { method: "DELETE" });
  expect(await parts()).toEqual([[first, false], [second, false], [third, true]]);
  await app.request(`${ORIGIN}/api/chats/${third}`, { method: "DELETE" });
  expect(await parts()).toEqual([[first, false], [second, true]]);
  expect(titles(await watchUntil(second, () => true))).toEqual([]);
});

test("a part that moves to a project leaves the conversation with what was asked in it", { tags: ["CHAT-19"] }, async () => {
  await restartWith({ words: ["ok"], calls: [ask("Count"), finish] });
  const first = await goOn();
  await talk(first, "Count the pears");
  await restartWith({ words: ["ok"], calls: [ask("Weigh"), finish] });
  const second = await goOn();
  expect(titles(await talk(second, "Weigh the pears"))).toEqual(["Weigh"]);
  const project = await addProject();
  await put(`/api/chats/${second}/project`, { project });
  expect(await parts()).toEqual([[first, true]]);
  expect(titles(await watchUntil(second, () => true))).toEqual(["Weigh"]);
  expect(titles(await watchUntil(first, () => true))).toEqual([]);
});
