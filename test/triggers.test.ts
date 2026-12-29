import { appendFileSync, existsSync, mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { Chat } from "../server/chat.ts";
import { Triggers as TriggerStore } from "../server/triggers.ts";
import type { ChatSummary } from "../shared/chat.ts";
import type { Triggers } from "../shared/triggers.ts";
import type { UsageReport } from "../shared/usage.ts";
import {
  app,
  azure,
  createChat,
  FIRST,
  get,
  home,
  host,
  ORIGIN,
  post,
  put,
  restartWith,
  settle,
  start,
  watchUntil,
} from "./harness.ts";

const DAILY = { kind: "schedule", time: "12:00", days: [] as number[] };
const draft = (more: object = {}) => ({
  ...{ expert: "stock", title: "Morning count", message: "Count the apples" },
  ...{ when: DAILY, enabled: true, maxTokens: 200_000, maxRunsPerDay: 3 },
  ...more,
});

beforeEach(() => {
  const folder = join(home, "experts", "stock");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "EXPERT.md"), "---\nname: Stock keeper\ndescription: Counts\n---\n");
});

/** One o'clock in the afternoon, some days from today */
function afternoon(days: number): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 13);
}

const check = async (now?: Date) => (await host.agent).triggers.check(now);
const triggers = () => get<Triggers>("/api/triggers");

async function runs(): Promise<ChatSummary[]> {
  return (await get<ChatSummary[]>("/api/chats")).filter(({ request }) => request?.trigger);
}

/** Waits until the given number of runs exist and have ended. */
async function ended(count: number): Promise<ChatSummary[]> {
  for (;;) {
    const found = await runs();
    const { triggers: all } = await triggers();
    const over = found.every(({ request }) => ["done", "waiting"].includes(request!.state));
    if (found.length === count && over && all.every(({ running }) => !running)) return found;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

test("starts an expert at a set time, and once if several times were missed", { tags: ["AUTO-1"] }, async () => {
  expect((await post("/api/triggers", draft())).status).toBe(201);
  await check(new Date());
  expect(await runs()).toEqual([]);

  await check(afternoon(1));
  await check(afternoon(1));
  const [first] = await ended(1);
  expect(first).toMatchObject({
    title: "Morning count",
    request: { expert: "stock", state: "waiting", unread: true },
  });
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("This request started by itself");

  await check(afternoon(4));
  await ended(2);
  const [trigger] = (await triggers()).triggers;
  expect(trigger).toMatchObject({ enabled: true, lastRun: { at: afternoon(4).toISOString() } });
  expect(new Date(trigger!.nextRun!).getHours()).toBe(12);

  // Opening the conversation is enough to have read it.
  await watchUntil(first!.id, () => true);
  expect((await runs()).filter(({ request }) => request!.unread)).toHaveLength(1);
});

test("starts only on the chosen days", { tags: ["AUTO-1"] }, async () => {
  const day = afternoon(2).getDay();
  await post("/api/triggers", draft({ when: { ...DAILY, days: [day] } }));
  await check(afternoon(1));
  expect(await runs()).toEqual([]);
  await check(afternoon(2));
  await ended(1);
});

test("starts when new files are complete", { tags: ["AUTO-2"] }, async () => {
  const file = (day: string) => join(home, "batch", day, "summary.csv");
  for (const day of ["1224", "1225", "1226"]) mkdirSync(join(home, "batch", day), { recursive: true });
  writeFileSync(file("1224"), "old");
  const when = { kind: "files", path: join(home, "batch", "*", "summary.csv") };
  await post("/api/triggers", draft({ when }));
  await check();
  await check();

  writeFileSync(file("1225"), "first line\n");
  await check();
  appendFileSync(file("1225"), "second line\n");
  await check();
  expect(await runs()).toEqual([]);
  await check();
  const [first] = await ended(1);
  const { messages } = await watchUntil(first!.id, () => true);
  expect(messages[0]!.text).toBe(`Count the apples\n\n${file("1225")}`);

  await check();
  await check();
  await ended(1);

  // Files that came while the app was closed count too.
  await host.stop();
  writeFileSync(file("1226"), "");
  await start();
  await check();
  await check();
  await ended(2);
});

test("looks for work every minute", { tags: ["AUTO-1", "AUTO-2"] }, async () => {
  await host.stop();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  await start();
  const path = join(home, "summary.csv");
  await post("/api/triggers", draft({ when: { kind: "files", path } }));
  writeFileSync(path, "all");
  const afterAMinute = async () => {
    vi.advanceTimersByTime(60_000);
    return (await runs()).length;
  };
  await expect.poll(afterAMinute).toBe(1);
  await ended(1);
});

test("takes the newest file when it is run at once", { tags: ["AUTO-5"] }, async () => {
  mkdirSync(join(home, "batch"));
  const file = (day: string) => join(home, "batch", `${day}.csv`);
  for (const [day, time] of [["1224", 1], ["1226", 3], ["1225", 2]] as const) {
    writeFileSync(file(day), "");
    utimesSync(file(day), time, time);
  }
  await post("/api/triggers", draft({ when: { kind: "files", path: join(home, "batch", "*.csv") } }));
  const [trigger] = (await triggers()).triggers;
  expect((await post(`/api/triggers/${trigger!.id}/run`, {})).ok).toBe(true);
  const [run] = await ended(1);
  const { messages } = await watchUntil(run!.id, () => true);
  expect(messages[0]!.text).toBe(`Count the apples\n\n${file("1226")}`);
});

/** Has the model go on and on. Each time counts 105 tokens. */
function restartWithoutEnd(): Promise<void> {
  const view = { name: "view", args: { path: join(home, "experts", "stock", "EXPERT.md") } };
  return restartWith({ words: ["Yes"], calls: Array.from({ length: 30 }, () => view) });
}

test("stops a run at its limit and doesn't start more than allowed per day", { tags: ["AUTO-3", "AUTO-6", "USAGE-1"] }, async () => {
  await restartWithoutEnd();
  await post("/api/triggers", draft({ maxTokens: 1000, maxRunsPerDay: 1 }));
  await check(afternoon(1));
  const [run] = await ended(1);
  expect(run!.request).toMatchObject({
    state: "waiting",
    problem: { code: "token-limit", detail: "1000" },
  });
  expect(azure.requests).toHaveLength(10);

  const { id } = (await triggers()).triggers[0]!;
  const today = new Date();
  await post(`/api/triggers/${id}/run`, {});
  await ended(2);
  await post(`/api/triggers/${id}/run`, {});
  await ended(2);
  expect((await triggers()).triggers[0]!.lastRun!.problem).toEqual({ code: "trigger-limit", detail: "1" });

  // What the user asks afterwards is not automatic, and has no limit.
  await post(`/api/chats/${run!.id}/messages`, { text: "Go on", model: FIRST });
  await watchUntil(run!.id, (s) => !s.running && s.messages.at(-1)!.role === "assistant");
  const month = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  const { records } = await get<UsageReport>(`/api/usage?month=${month}`);
  const used = (automatic: boolean) =>
    records.filter((record) => record.chatId === run!.id && record.automatic === automatic);
  expect(used(true)).toMatchObject([{ input: 1000, output: 50, expert: "stock" }]);
  expect(used(false)).toHaveLength(1);
  expect((await runs()).find((chat) => chat.id === run!.id)!.request!.problem).toBeUndefined();
});

test("stops as soon as a run has used exactly its limit", { tags: ["AUTO-3"] }, async () => {
  await restartWithoutEnd();
  await post("/api/triggers", draft({ maxTokens: 1050 }));
  await check(afternoon(1));
  await ended(1);
  expect(azure.requests).toHaveLength(10);
});

test("a run that has reached its limit doesn't end the app if it can't be stopped", { tags: ["AUTO-3"] }, async () => {
  const unhandled = vi.fn();
  process.on("unhandledRejection", unhandled);
  onTestFinished(() => void process.off("unhandledRejection", unhandled));
  const { stop } = Chat.prototype;
  const stopping = vi.spyOn(Chat.prototype, "stop").mockImplementation(async function (this: Chat) {
    await stop.call(this);
    throw new Error("Connection closed");
  });
  onTestFinished(() => stopping.mockRestore());
  await restartWithoutEnd();
  await post("/api/triggers", draft({ maxTokens: 1000 }));
  await check(afternoon(1));
  await ended(1);
  await setImmediate();
  expect(stopping).toHaveBeenCalled();
  expect(unhandled).not.toHaveBeenCalled();
});

/** What the model was sent about the automatic work */
const sent = () => azure.requests.filter(({ body }) => JSON.stringify(body).includes("Count the apples"));

const pause = async (paused: boolean) => {
  expect((await post("/api/triggers/pause", { paused })).ok).toBe(true);
};

test("a pause holds back what is in line, but not the user", { tags: ["AUTO-4", "REQ-7"] }, async () => {
  const words = ["a", "b", "c"];
  const goesOn = Promise.withResolvers<void>();
  await restartWith({ words, until: goesOn.promise }, { parallelRequests: 1 });
  await post("/api/triggers", draft());
  const manual = await createChat({ expert: "stock" });
  await post(`/api/chats/${manual}/messages`, { text: "By hand", model: FIRST });
  await check(afternoon(1));
  expect(await runs()).toMatchObject([{ request: { state: "queued" } }]);
  await pause(true);
  goesOn.resolve();
  await settle();
  expect(await runs()).toMatchObject([{ request: { state: "queued" } }]);
  await restartWith({ words }, { parallelRequests: 1 });
  await settle();
  expect(sent()).toHaveLength(0);

  // Neither what the user writes there nor what the user starts is automatic.
  const [run] = await runs();
  await post(`/api/chats/${run!.id}/messages`, { text: "Only the pears", model: FIRST });
  await post("/api/triggers", draft({ title: "At once", message: "Count the plums" }));
  const { id } = (await triggers()).triggers[1]!;
  await post(`/api/triggers/${id}/run`, {});
  await settle();
  expect(sent()).toHaveLength(0);
  const { messages } = await watchUntil(run!.id, () => true);
  expect(messages.map(({ text }) => text)).toEqual(["Only the pears", "abc"]);
  expect(JSON.stringify(azure.requests.map(({ body }) => body))).toContain("Count the plums");

  await pause(false);
  await ended(2);
  expect(sent()).toHaveLength(1);
});

test("a pause breaks off what is in progress, which goes on afterwards", { tags: ["AUTO-4"] }, async () => {
  const goesOn = Promise.withResolvers<void>();
  await restartWith({ words: ["a", "b", "c", "d", "e"], until: goesOn.promise });
  await post("/api/triggers", draft());
  await check(afternoon(1));
  const [run] = await runs();
  await watchUntil(run!.id, ({ messages }) => messages.some(({ role }) => role === "assistant"));
  await post(`/api/chats/${run!.id}/messages`, { text: "And the pears", model: FIRST });
  await pause(true);
  goesOn.resolve();
  await settle();
  const texts = async () => (await watchUntil(run!.id, () => true)).messages.map(({ text }) => text);
  // What the user has written in the meantime is not automatic.
  expect((await texts()).slice(-2)).toEqual(["And the pears", "abcde"]);
  expect(await runs()).toMatchObject([{ request: { state: "queued" } }]);

  await pause(false);
  await ended(1);
  const { messages } = await watchUntil(run!.id, () => true);
  expect(messages.slice(-2)).toMatchObject([{ role: "resume" }, { role: "assistant", text: "abcde" }]);
});

test("pauses everything without making up for it later", { tags: ["AUTO-4"] }, async () => {
  await post("/api/triggers", draft());
  await post("/api/triggers/pause", { paused: true });
  await check(afternoon(1));
  expect(await triggers()).toMatchObject({ paused: true, triggers: [{ nextRun: null, lastRun: null }] });

  await host.stop();
  await start();
  expect((await triggers()).paused).toBe(true);
  await post("/api/triggers/pause", { paused: false });
  await check();
  expect(await runs()).toEqual([]);
  await check(afternoon(1));
  await ended(1);
});

test("ignores files that came during a pause", { tags: ["AUTO-4"] }, async () => {
  const folder = join(home, "batch");
  mkdirSync(folder);
  await post("/api/triggers", draft({ when: { kind: "files", path: join(folder, "*.csv") } }));
  await post("/api/triggers/pause", { paused: true });
  writeFileSync(join(folder, "during.csv"), "");
  await post("/api/triggers/pause", { paused: false });
  writeFileSync(join(folder, "after.csv"), "");
  await check();
  await check();
  const [run] = await ended(1);
  const { messages } = await watchUntil(run!.id, () => true);
  expect(messages[0]!.text).toBe(`Count the apples\n\n${join(folder, "after.csv")}`);
});

test("can be changed, switched off and deleted", { tags: ["AUTO-5"] }, async () => {
  await post("/api/triggers", draft());
  const { id } = (await triggers()).triggers[0]!;
  expect((await put(`/api/triggers/${id}`, draft({ title: "Count", enabled: false }))).status).toBe(204);
  await check(afternoon(1));
  expect(await triggers()).toMatchObject({ triggers: [{ id, title: "Count", enabled: false, lastRun: null }] });

  await app.request(`${ORIGIN}/api/triggers/${id}`, { method: "DELETE" });
  expect((await triggers()).triggers).toEqual([]);
  expect((await put(`/api/triggers/${id}`, draft())).status).toBe(404);
});

test("says what is wrong with a path or an expert", { tags: ["AUTO-6"] }, async () => {
  const relative = await post("/api/triggers", draft({ when: { kind: "files", path: "a.csv" } }));
  expect((await relative.json()).error).toEqual({ code: "trigger-path-relative", detail: "a.csv" });

  const missing = join(home, "nowhere");
  await post("/api/triggers", draft({ when: { kind: "files", path: join(missing, "*.csv") } }));
  await check();
  expect((await triggers()).triggers).toMatchObject([
    { problem: { code: "trigger-folder-missing", detail: missing } },
  ]);

  await post("/api/triggers", draft({ expert: "nobody" }));
  await check(afternoon(1));
  expect((await triggers()).triggers[1]).toMatchObject({
    running: false,
    lastRun: { problem: { code: "expert-not-found", detail: "nobody" } },
  });
});

/** Automatic work beside the app. `starts` has what was started, with its files. */
function watchFolders() {
  const program = pathToFileURL(join(import.meta.dirname, "silent-folders.ts"));
  vi.stubEnv("NODE_OPTIONS", `${process.env.NODE_OPTIONS ?? ""} --import ${program}`);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => void vi.useRealTimers());
  const starts: [string, string[]][] = [];
  const runner = {
    start: async ({ title }: { title: string }, files: string[]) => (starts.push([title, files]), title),
    isRunning: () => false,
    isPaused: () => false,
  };
  const store = new TriggerStore(join(home, "watched"), runner);
  onTestFinished(() => store.stop());

  const folder = (name: string) => join(home, name);
  const file = (name: string) => join(folder(name), "1224.csv");
  const hush = (name: string) => writeFileSync(`${folder(name)}.silent`, "");
  const wake = (name: string) => rmSync(`${folder(name)}.silent`);
  /** Until the store no longer waits for a folder */
  const losePatience = () => void vi.advanceTimersByTime(20_000);
  const add = async (title: string, when: object) => {
    const { enabled, ...rest } = draft({ title, when });
    await store.save(rest as Parameters<TriggerStore["save"]>[0], enabled);
  };
  const watch = (name: string) => add(name, { kind: "files", path: join(folder(name), "*.csv") });
  const problems = () => Object.fromEntries(store.list().triggers.map(({ title, problem }) => [title, problem]));
  return { store, starts, file, folder, hush, wake, losePatience, add, watch, problems };
}

test("a folder that doesn't answer keeps nothing else from starting", { tags: ["AUTO-10"] }, async () => {
  const { store, starts, file, folder, hush, wake, losePatience, add, watch, problems } = watchFolders();
  for (const name of ["share", "local"]) {
    mkdirSync(folder(name));
    await watch(name);
  }
  await add("noon", DAILY);
  writeFileSync(file("local"), "");
  await store.check();

  hush("share");
  writeFileSync(file("share"), "");
  const checked = store.check(afternoon(1));
  await expect.poll(() => starts.toSorted()).toEqual([["local", [file("local")]], ["noon", []]]);
  losePatience();
  await checked;
  const problem = { code: "trigger-folder-silent", detail: folder("share") };
  expect(problems()).toEqual({ share: problem, local: null, noon: null });

  // What came meanwhile counts.
  wake("share");
  for (let checks = 0; checks < 2; checks++) await store.check(afternoon(1));
  expect(starts.slice(2)).toEqual([["share", [file("share")]]]);
  expect(problems()).toEqual({ share: null, local: null, noon: null });
});

test("files that a silent folder had from the beginning don't count", { tags: ["AUTO-2", "AUTO-10"] }, async () => {
  const { store, starts, file, folder, hush, wake, losePatience, watch, problems } = watchFolders();
  mkdirSync(folder("share"));
  writeFileSync(file("share"), "old");
  hush("share");
  const saved = watch("share");
  losePatience();
  await saved;
  expect(problems()).toMatchObject({ share: { code: "trigger-folder-silent" } });

  wake("share");
  for (let checks = 0; checks < 3; checks++) await store.check();
  expect(starts).toEqual([]);
  appendFileSync(file("share"), " and new");
  for (let checks = 0; checks < 2; checks++) await store.check();
  expect(starts).toEqual([["share", [file("share")]]]);
});

test("what was deleted doesn't start once its folder answers", { tags: ["AUTO-5"] }, async () => {
  const { store, starts, file, folder, watch } = watchFolders();
  mkdirSync(folder("share"));
  await watch("share");
  writeFileSync(file("share"), "");
  await store.check();
  const checked = store.check();
  store.delete(store.list().triggers[0]!.id);
  await checked;
  expect(starts).toEqual([]);
});

test("says so when a path fits too many files", { tags: ["AUTO-6"] }, async () => {
  mkdirSync(join(home, "batch"));
  for (let file = 0; file <= 5000; file++) writeFileSync(join(home, "batch", `${file}.csv`), "");
  const when = { kind: "files", path: join(home, "batch", "*.csv") };
  await post("/api/triggers", draft({ when }));
  await check();
  const problem = { code: "trigger-too-many-files", detail: "5000" };
  expect((await triggers()).triggers).toMatchObject([{ problem }]);
});

test("goes on with a run after the app was closed", { tags: ["REQ-7"] }, async () => {
  await restartWith({ words: ["a", "b", "c", "d", "e"], delayMs: 2000 });
  await post("/api/triggers", draft());
  await check(afternoon(1));
  while ((await runs()).length === 0) await new Promise((resolve) => setTimeout(resolve, 50));
  const [run] = await runs();
  expect(run!.request!.state).toBe("working");
  expect(run!.request!.problem).toBeUndefined();

  await restartWith({ words: ["Three"] });
  await ended(1);
  const { messages } = await watchUntil(run!.id, () => true);
  expect(messages.at(-1)!.text).toBe("Three");
  expect(await runs()).toMatchObject([{ id: run!.id }]);
});

test("is set up in a conversation only if the user agrees", { tags: ["AUTO-7"] }, async () => {
  const { enabled: _, maxTokens: __, maxRunsPerDay: ___, ...args } = draft();
  const save = { name: "save_trigger", args };
  await restartWith({ words: ["Yes"], calls: [save, save] });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Count every day", model: FIRST });

  const refused = await watchUntil(id, (s) => s.approvals.length > 0);
  expect(refused.approvals).toMatchObject([
    { kind: "trigger", name: "Stock keeper", trigger: { ...args, maxTokens: 200_000, maxRunsPerDay: 3 } },
  ]);
  await post(`/api/chats/${id}/approvals/${refused.approvals[0]!.id}`, { decision: "deny" });
  const again = await watchUntil(
    id,
    (s) => s.approvals.length > 0 && s.approvals[0]!.id !== refused.approvals[0]!.id,
  );
  expect((await triggers()).triggers).toEqual([]);
  await post(`/api/chats/${id}/approvals/${again.approvals[0]!.id}`, { decision: "once" });
  await watchUntil(id, (s) => !s.running);
  expect((await triggers()).triggers).toMatchObject([{ title: "Morning count", enabled: true }]);
});

test("waits for the same permissions as other work", { tags: ["AUTO-8"] }, async () => {
  const path = join(home, "experts", "stock", "knowledge", "apples.md");
  mkdirSync(dirname(path));
  const create = { name: "create", args: { path, file_text: "Count them by the box" } };
  await restartWith({ words: ["Yes"], calls: [create] });
  await post("/api/triggers", draft());
  await check(afternoon(1));
  while (!(await runs())[0]?.request!.approvals[0]) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const [run] = await runs();
  expect(run!.request).toMatchObject({ state: "waiting", approvals: [{ kind: "write" }] });
  expect(existsSync(path)).toBe(false);

  const [approval] = run!.request!.approvals;
  await post(`/api/chats/${run!.id}/approvals/${approval!.id}`, { decision: "once" });
  await ended(1);
  expect(existsSync(path)).toBe(true);
});
