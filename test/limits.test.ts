import { join } from "node:path";
import type { SessionEvent } from "@microsoft/copilot-sdk";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import type { Chat } from "../server/chat.ts";
import { ClaudeEvents } from "../server/claude/events.ts";
import { eventTranslator } from "../server/copilot/events.ts";
import { Dispatcher } from "../server/dispatcher.ts";
import { Outbox } from "../server/outbox.ts";
import { ToolEvents } from "../server/toolEvents.ts";
import { type ChatState, type ChatSummary, emptyChat, type UsageLimit } from "../shared/chat.ts";
import { addExpert } from "./folders.ts";
import {
  azure,
  createChat,
  FIRST,
  get,
  home,
  host,
  post,
  restartWith,
  SECOND,
  settle,
  start,
  watchUntil,
} from "./harness.ts";

const MINUTE_MS = 60_000;

afterEach(() => void vi.useRealTimers());

let isOver: boolean;
const limited = () => !isOver;

const say = (id: string, text: string, model = FIRST) => post(`/api/chats/${id}/messages`, { text, model });
const see = (id: string) => watchUntil(id, () => true);
/** The conversation, once a limit has broken off the reply */
const held = (id: string) => watchUntil(id, ({ running, resumesAt }) => !running && resumesAt !== null);
const answered = (id: string) =>
  watchUntil(id, ({ running, queue, messages }) => !running && queue.length === 0 && messages.at(-1)!.role === "assistant");
const minutesUntil = ({ resumesAt }: ChatState) => (Date.parse(resumesAt!) - Date.now()) / MINUTE_MS;
const rolesOf = ({ messages }: ChatState) => messages.map(({ role }) => role);
const chats = () => get<ChatSummary[]>("/api/chats");

test("a reply that a usage limit breaks off goes on, also after a restart", { tags: ["CHAT-12"] }, async () => {
  isOver = false;
  await restartWith({ words: ["ok"], limited });
  const id = await createChat();
  await say(id, "Count the stock");
  const first = await held(id);
  expect(minutesUntil(first)).toBeGreaterThan(0.8);
  expect(minutesUntil(first)).toBeLessThanOrEqual(1);
  expect((await chats())[0]!.resumesAt).toBe(first.resumesAt);

  // Each time in vain makes the next pause longer.
  await post(`/api/chats/${id}/retry`, {});
  await watchUntil(id, ({ running }) => running);
  const second = await held(id);
  expect(minutesUntil(second)).toBeGreaterThan(1.8);

  await host.stop();
  await start();
  const { resumesAt } = second;
  expect(await see(id)).toMatchObject({ resumesAt, running: false });
  isOver = true;
  await post(`/api/chats/${id}/retry`, {});
  const state = await answered(id);
  expect(rolesOf(state)).toEqual(["user", "resume", "resume", "assistant"]);
  // The model needs the message only once more.
  const [last] = azure.requests.slice(-1);
  expect(JSON.stringify(last!.body).match(/Count the stock/g)).toHaveLength(2);
  expect(state).toMatchObject({ resumesAt: null, error: null });
  expect((await chats())[0]!.resumesAt).toBeUndefined();
});

test("a new message doesn't wait for the end of a limit, and brings its model", { tags: ["CHAT-12"] }, async () => {
  isOver = false;
  await restartWith({ words: ["ok"], limited });
  const id = await createChat();
  await say(id, "Count the stock");
  await held(id);
  isOver = true;
  await say(id, "Count the pears too", SECOND);
  await expect.poll(async () => rolesOf(await see(id))).toEqual(["user", "resume", "assistant", "user", "assistant"]);
  expect((await answered(id)).model).toBe(SECOND);
});

test("the user can give up a reply that waits for the end of a limit", { tags: ["CHAT-12", "EXPERT-16"] }, async () => {
  addExpert("stock", "Stock");
  const args = { expert: "stock", title: "Count", message: "Please count", follow_up: true };
  const calls = [
    { by: "ask_expert", name: "ask_expert", args },
    { by: "Instructions for stock", name: "finish_request", args: { conclusion: "Counted" } },
  ];
  // It is reached once tsukibito has asked.
  const limited = (content: string) => content.includes("ask_expert") && content.includes("Please count");
  await restartWith({ words: ["ok"], calls, limited });
  const id = await createChat();
  await say(id, "Count the stock");
  await held(id);
  await expect.poll(async () => (await see(id)).queue).toMatchObject([{ role: "report" }]);
  await post(`/api/chats/${id}/stop`, {});
  await settle();
  // The answer of the expert would have made it go on.
  const state = await see(id);
  expect(state).toMatchObject({ resumesAt: null, running: false, queue: [{ role: "report" }] });
  expect(rolesOf(state)).toEqual(["user", "request"]);
});

test("a project can leave it to the user to go on after a limit", { tags: ["CHAT-12"] }, async () => {
  isOver = false;
  addExpert("stock", "Stock");
  await restartWith({ words: ["ok"], limited });
  const draft = { name: "Move the stock", resumeAfterLimit: false };
  const { id: project } = await (await post("/api/projects", draft)).json();
  const id = await createChat({ expert: "stock", project });
  await say(id, "Count the stock");
  await settle();
  expect((await see(id)).error).toMatch(/limit reached/i);
  const [request] = await chats();
  expect(request).toMatchObject({ request: { state: "waiting", problem: { code: "unexpected" } } });
  expect(request!.resumesAt).toBeUndefined();
});

/** Sends "Go" to a conversation that a limit refuses once. Returns the texts that arrived there. */
async function sendOnce(limit: UsageLimit) {
  const sent: string[] = [];
  const state: ChatState = { ...emptyChat, model: FIRST };
  const chat = {
    id: "a",
    state,
    async send(text: string) {
      sent.push(text);
      if (sent.length > 1) return;
      dispatcher.notice(chat, { type: "message", message: { id: "1", role: "user", text } });
      dispatcher.notice(chat, { type: "failed", error: "Limit reached", limit });
    },
  } as unknown as Chat;
  const dispatcher = new Dispatcher(new Outbox(join(home, "own-outbox")), {
    ...{ limit: () => 1, counts: () => false, paused: () => false, resumes: () => true },
    ...{ open: async () => chat, compose: async ({ text }) => ({ text, files: [] }), onQueue: () => {}, onEnd: () => {} },
  });
  onTestFinished(() => dispatcher.stop());
  await dispatcher.add({ chatId: "a", text: "Go" });
  return { sent, dispatcher };
}

/** Stands still until a test moves it on. */
function stopClock(): number {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  return Date.now();
}

test("it goes on by itself at the time that the provider names", { tags: ["CHAT-12"] }, async () => {
  const now = stopClock();
  const { sent, dispatcher } = await sendOnce({ until: new Date(now + 90_000).toISOString() });
  await vi.advanceTimersByTimeAsync(89_999);
  expect(sent).toEqual(["Go"]);
  await vi.advanceTimersByTimeAsync(1);
  expect(sent).toEqual(["Go", expect.stringContaining("You were interrupted")]);
  expect(dispatcher.resumesAt("a")).toBeUndefined();
});

test("it goes on even if the time comes while the app looks at the clock", { tags: ["CHAT-12"] }, async () => {
  const until = stopClock() + 90_000;
  const { sent, dispatcher } = await sendOnce({ until: new Date(until).toISOString() });
  vi.setSystemTime(until);
  vi.spyOn(Date, "now").mockReturnValueOnce(until - 1);
  dispatcher.next();
  await vi.advanceTimersByTimeAsync(1);
  expect(sent).toHaveLength(2);
});

test("a time that is over already counts like none", { tags: ["CHAT-12"] }, async () => {
  const { dispatcher } = await sendOnce({ until: new Date(0).toISOString() });
  expect(Date.parse(dispatcher.resumesAt("a")!)).toBeGreaterThan(Date.now() + 50_000);
});

test("tells a limit from other errors of Copilot", { tags: ["CHAT-12"] }, () => {
  const translate = eventTranslator(() => null);
  const failed = (data: object) =>
    translate({ type: "session.error", data: { message: "No", ...data } } as SessionEvent)[0];
  expect(failed({ errorType: "rate_limit" })).toMatchObject({ limit: {} });
  expect(failed({ errorType: "quota", errorCode: "quota_exceeded" })).toMatchObject({ limit: {} });
  expect(failed({ errorType: "quota", errorCode: "billing_not_configured" })).not.toHaveProperty("limit");
  expect(failed({ errorType: "query" })).toEqual({ type: "failed", error: "No" });
});

test("knows from Claude when the limit of a plan is over", { tags: ["CHAT-12"] }, () => {
  // What Claude Code sends when the plan is used up, without what the app doesn't read
  const events = new ClaudeEvents({ tools: new ToolEvents(() => null), servers: [], logs: new Map(), before: [] });
  const seconds = 1_798_386_281;
  const reason = "You've hit your 5-hour limit";
  const messages = [
    { type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: seconds } },
    { type: "assistant", error: "rate_limit", message: { id: "1", content: [{ type: "text", text: reason }] } },
    { type: "result", subtype: "success", is_error: true, result: reason, modelUsage: {} },
  ] as unknown as SDKMessage[];
  expect(messages.flatMap((message) => events.translate(message))).toEqual([
    { type: "failed", error: reason, limit: { until: new Date(seconds * 1000).toISOString() } },
    { type: "finished" },
  ]);
});
