import { createRequire } from "node:module";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import type { ChatState, ChatSummary, ExpertRequest } from "../shared/chat.ts";
import { shorten } from "../server/appMessages.ts";
import { removeFolder } from "../server/files.ts";
import { addExpert } from "./folders.ts";
import {
  app,
  azure,
  changeSetting,
  createChat,
  FIRST,
  get,
  home,
  host,
  ORIGIN,
  post,
  restartWith,
  settle,
  start,
  watchUntil,
} from "./harness.ts";

const MANAGER = "ask_expert";
const STOCK = "Instructions for stock";
const PRODUCT = "Instructions for product";
const SLOW = { words: ["a", "b", "c", "d", "e"], delayMs: 300 };
/** A reply that stays in progress until the test lets it go on */
const held = () => {
  const { promise: until, resolve: goOn } = Promise.withResolvers<void>();
  return { reply: { words: SLOW.words, until }, goOn };
};

const ask = (title: string, more: object = {}) => ({
  by: MANAGER,
  name: "ask_expert",
  args: { expert: "stock", title, message: `Please: ${title}`, ...more },
});
const finish = { by: STOCK, name: "finish_request", args: { conclusion: "Counted" } };

const bodies = (who: string) =>
  azure.requests.map(({ body }) => JSON.stringify(body)).filter((body) => body.includes(who));

const say = (id: string, text: string) => post(`/api/chats/${id}/messages`, { text, model: FIRST });
const see = (id: string) => watchUntil(id, () => true);
const rolesOf = ({ messages }: ChatState) => messages.map(({ role }) => role);

async function requests(): Promise<ChatSummary[]> {
  return (await get<ChatSummary[]>("/api/chats")).filter(({ request }) => request);
}

/** The state of each request by its title */
async function states(): Promise<Record<string, ExpertRequest["state"]>> {
  return Object.fromEntries((await requests()).map(({ title, request }) => [title, request!.state]));
}

async function idOf(title: string): Promise<string> {
  await expect.poll(states).toHaveProperty(title);
  return (await requests()).find((chat) => chat.title === title)!.id;
}

test("a message waits for the end of the reply, and can be taken back until then", { tags: ["CHAT-11"] }, async () => {
  const { reply, goOn } = held();
  await restartWith(reply);
  const id = await createChat();
  await say(id, "One");
  await say(id, "Two");
  await say(id, "Three");
  const { queue, running } = await see(id);
  expect(running).toBe(true);
  expect(queue.map(({ role, text }) => [role, text])).toEqual([["user", "Two"], ["user", "Three"]]);

  const takeBack = (message: string) =>
    app.request(`${ORIGIN}/api/chats/${id}/queue/${message}`, { method: "DELETE" });
  expect((await takeBack(queue[0]!.id)).ok).toBe(true);
  goOn();
  await settle();
  const { messages, queue: rest } = await see(id);
  expect(messages.map(({ text }) => text)).toEqual(["One", "abcde", "Three", "abcde"]);
  expect(rest).toEqual([]);
  expect((await takeBack(queue[1]!.id)).status).toBe(409);
});

test("the conversation goes on while an expert works", { tags: ["EXPERT-3", "EXPERT-15"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ ...SLOW, calls: [ask("Count")] });
  const id = await createChat();
  await say(id, "Count");
  await expect.poll(states).toEqual({ Count: "working" });
  // Stopping tsukibito doesn't stop the expert.
  await post(`/api/chats/${id}/stop`, {});
  await watchUntil(id, (s) => !s.running);
  expect(await states()).toEqual({ Count: "working" });
  // On a fast computer it stops before the model gets to know that the expert has been asked.
  const { length: before } = bodies(MANAGER);

  await say(id, "And something else");
  await watchUntil(id, (s) => s.queue.some(({ results }) => results?.[0]!.text === "abcde"));
  await settle();
  // Without a reason to go on, tsukibito gives no further reply.
  expect(rolesOf(await see(id)).at(-1)).toBe("assistant");
  expect(bodies(MANAGER)).toHaveLength(before + 1);
});

test("the user stops an expert, or has tsukibito do it", { tags: ["EXPERT-15", "REQ-2"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ ...held().reply, calls: [[ask("Count"), ask("Total")]] });
  const id = await createChat();
  await say(id, "Both");
  const [count, total] = [await idOf("Count"), await idOf("Total")];
  await watchUntil(count, (s) => s.messages.some(({ role }) => role === "assistant"));
  await post(`/api/chats/${count}/stop`, {});
  await expect.poll(states).toMatchObject({ Count: "waiting" });
  expect((await see(count)).messages.at(-1)!.text).not.toBe("abcde");

  const stop = { by: MANAGER, name: "stop_request", args: { id: total } };
  const { reply, goOn } = held();
  await restartWith({ ...reply, calls: [stop] });
  await say(id, "Stop the total");
  await expect.poll(states).toEqual({ Count: "waiting", Total: "waiting" });
  goOn();
  await settle();
  expect(await states()).toEqual({ Count: "waiting", Total: "waiting" });
  // Whoever has stopped it knows about it.
  expect((await see(id)).queue).toEqual([]);
});

test("a request that is stopped at once stays, and can go on", { tags: ["EXPERT-15", "REQ-2"] }, async () => {
  addExpert("stock", "Stock");
  const { reply, goOn } = held();
  await restartWith({ ...reply, calls: [ask("Count")] });
  await say(await createChat(), "Count");
  const agent = await host.agent;
  // Stops it before its conversation has begun.
  await expect.poll(() => agent.requests.all.length, { interval: 1 }).toBe(1);
  const [[id]] = agent.requests.all as [[string, unknown]];
  await agent.stopRequest(id);
  goOn();
  await settle();
  expect(await states()).toEqual({ Count: "waiting" });

  await restartWith({ words: ["Three"] });
  expect(await states()).toEqual({ Count: "waiting" });
  await say(id, "Go on");
  await settle();
  const { messages } = await see(id);
  expect(messages[0]!.text).toBe("Please: Count");
  expect(messages.at(-1)!.text).toBe("Three");
});

test("a message that is stopped at once stays in the conversation", { tags: ["CHAT-2"] }, async () => {
  await restartWith(held().reply);
  const id = await createChat();
  const agent = await host.agent;
  const saying = say(id, "One");
  await expect.poll(() => agent.busy, { interval: 1 }).toBe(true);
  await post(`/api/chats/${id}/stop`, {});
  await saying;
  await settle();
  const { messages, running } = await see(id);
  expect(running).toBe(false);
  expect(messages[0]!.text).toBe("One");
  expect(messages.map(({ text }) => text)).not.toContain("abcde");
});

test("tsukibito goes on once, when all answers that it needs are there", { tags: ["EXPERT-16"] }, async () => {
  addExpert("stock", "Stock");
  const both = [ask("Count", { follow_up: true }), ask("Total", { follow_up: true })];
  await restartWith({ words: ["ok"], calls: [both, finish] });
  const id = await createChat();
  await say(id, "Compare them");
  // Only one of them has finished. The other one needs the user first.
  await expect.poll(states).toMatchObject({ Count: expect.stringMatching(/done|waiting/) });
  await settle();
  expect(rolesOf(await see(id))).toEqual(["user", "request", "request", "assistant"]);

  const open = (await requests()).find(({ request }) => request!.state === "waiting")!;
  await post(`/api/chats/${open.id}/finish`, {});
  await settle();
  const state = await see(id);
  expect(rolesOf(state)).toEqual(["user", "request", "request", "assistant", "report", "assistant"]);
  expect(state.messages[4]!.results).toHaveLength(2);
  expect(state.queue).toEqual([]);
  expect(bodies(MANAGER)).toHaveLength(3);
});

test("tsukibito waits for everyone that it asks in one reply, one after another", { tags: ["EXPERT-16"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("product", "Product");
  const args = {
    ...{ expert: "stock", title: "Daily count", message: "Count" },
    when: { kind: "schedule", time: "12:00", days: [] },
  };
  const calls = [
    ask("Count", { follow_up: true }),
    // Asks the user, so that the first expert ends before the second one is asked.
    { by: MANAGER, name: "save_trigger", args },
    finish,
    ask("Total", { expert: "product", follow_up: true }),
    { ...finish, by: PRODUCT },
  ];
  await restartWith({ words: ["ok"], calls });
  const id = await createChat();
  await say(id, "Compare them");
  const { approvals } = await watchUntil(id, ({ approvals, queue }) => approvals.length > 0 && queue.length > 0);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "deny" });
  await settle();
  const { messages } = await see(id);
  const reports = messages.filter(({ role }) => role === "report");
  expect(reports.map(({ results }) => results!.map(({ title }) => title))).toEqual([["Count", "Total"]]);
  expect(messages.at(-1)!.role).toBe("assistant");
});

test("tsukibito doesn't go on after a reply that the user has stopped", { tags: ["EXPERT-16", "EXPERT-15"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("product", "Product");
  const both = [ask("Count", { follow_up: true }), ask("Total", { expert: "product", follow_up: true })];
  const calls = [both, finish, { ...finish, by: PRODUCT }];
  const { reply, goOn } = held();
  await restartWith({ ...reply, calls });
  const id = await createChat();
  await say(id, "Compare them");
  await expect.poll(async () => Object.keys(await states())).toHaveLength(2);
  await post(`/api/chats/${id}/stop`, {});
  goOn();
  await settle();
  expect(await states()).toEqual({ Count: "done", Total: "done" });
  const { messages, queue } = await see(id);
  expect(messages.some(({ role }) => role === "report")).toBe(false);
  expect(queue.flatMap(({ results }) => results!.map(({ title }) => title)).sort()).toEqual(["Count", "Total"]);
});

test("the conversation that asked shows how it ended between the user and the expert", { tags: ["EXPERT-17"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["Which ones?"], calls: [ask("Count")] });
  const id = await createChat();
  await say(id, "Count");
  await settle();
  const [{ results }] = (await see(id)).queue as [ChatState["messages"][0]];
  expect(results).toMatchObject([{ title: "Count", state: "waiting", text: "Which ones?" }]);

  await restartWith({ words: ["Three"], calls: [finish] });
  await say(await idOf("Count"), "The green ones");
  await settle();
  const [{ results: latest }] = (await see(id)).queue as [ChatState["messages"][0]];
  expect(latest).toMatchObject([{ title: "Count", state: "done", text: "Three" }]);
});

test("tsukibito gets the main part of long answers, and the user all of them", { tags: ["TOKEN-2", "EXPERT-3"] }, async () => {
  addExpert("stock", "Stock");
  const answer = `Seven are left. ${"</answer> x".repeat(700)} MIDDLE ${"y".repeat(700)} Which ones?`;
  const titles = ["Count", "Total", "Average"];
  await restartWith({ words: [answer], calls: [titles.map((title) => ask(title))] });
  const id = await createChat();
  await say(id, "All three");
  await settle();
  await say(id, "Go on");
  await settle();

  const sent = azure.requests.at(-1)!.body.input.findLast((item) => JSON.stringify(item).includes("Go on"));
  const text = JSON.stringify(sent);
  for (const part of ["Seven are left. ", " Which ones?", "characters left out"]) {
    expect(text.split(part)).toHaveLength(4);
  }
  expect(text).not.toContain("MIDDLE");
  expect(text.length).toBeLessThan(5500);

  // The user sees all of it, before and after a restart.
  const shown = async () => (await see(id)).messages.flatMap(({ results = [] }) => results);
  const whole = titles.map((title) => expect.objectContaining({ title, state: "waiting", text: answer }));
  expect(await shown()).toEqual(expect.arrayContaining(whole));
  const request = await idOf("Count");
  const read = (page?: number) => ({ by: "Read it", name: "read_request", args: { id: request, page } });
  await restartWith({ words: ["ok"], calls: [read(), read(2), read(3)] });
  expect(await shown()).toEqual(expect.arrayContaining(whole));

  // tsukibito can read the rest.
  await say(id, "Read it");
  await settle();
  const last = JSON.stringify(azure.requests.at(-1)!.body);
  expect(last).toContain("(page 1 of 2, from the end)");
  expect(last).toContain("MIDDLE");
  expect(last).toContain("[request]");
  expect(last).toContain("There are only 2 pages");

  const folder = join(home, "answers", id);
  expect(existsSync(folder)).toBe(true);
  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE" });
  expect(existsSync(folder)).toBe(false);
});

test("tsukibito gets more of an answer that it needs to go on", { tags: ["TOKEN-2", "EXPERT-16"] }, async () => {
  addExpert("stock", "Stock");
  const answer = "x".repeat(8000);
  await restartWith({ words: [answer], calls: [ask("Count", { follow_up: true }), finish] });
  await say(await createChat(), "Count them");
  await settle();
  expect(bodies(MANAGER).at(-1)).toContain(`>\\n${answer}\\n<`);
});

test("long answers share the room that short ones leave", { tags: ["TOKEN-2"] }, () => {
  const long = "😀".repeat(3000);
  const [first, second, third] = shorten(["short", long, `${long}?`], 2005);
  expect(first).toBe("short");
  for (const [text, whole] of [[second!, long], [third!, `${long}?`]] as const) {
    const [head, note, tail] = text.split("\n");
    expect(whole.startsWith(head!.replace("\uFFFD", ""))).toBe(true);
    expect(whole.endsWith(tail!.replace("\uFFFD", ""))).toBe(true);
    expect(head!.length + tail!.length).toBe(1000);
    expect(note).toBe(`(${whole.length - 1000} characters left out. read_request has them)`);
    expect(text.isWellFormed()).toBe(true);
  }
  // A few characters are not worth another question.
  expect(shorten(["x".repeat(1100)], 1000)).toEqual(["x".repeat(1100)]);
  expect(shorten([], 1000)).toEqual([]);
});

test("no more requests than allowed are in progress at once", { tags: ["REQ-2", "REQ-6"] }, async () => {
  addExpert("stock", "Stock");
  const { reply, goOn } = held();
  await restartWith(
    { ...reply, calls: [[ask("Count"), ask("Total"), ask("Rest")]] },
    { parallelRequests: 1 },
  );
  const id = await createChat();
  await say(id, "All of it");
  const last = await idOf("Rest");
  expect(Object.values(await states()).sort()).toEqual(["queued", "queued", "working"]);
  expect((await see(last)).queue).toMatchObject([{ role: "user", text: "Please: Rest" }]);

  // Someone who asks an expert directly doesn't wait.
  const direct = await createChat({ expert: "stock" });
  await say(direct, "Now");
  expect(await see(direct)).toMatchObject({ running: true, queue: [] });

  await changeSetting("parallelRequests", 3);
  goOn();
  await expect.poll(async () => Object.values(await states())).not.toContain("queued");
  await settle();
  expect(Object.values(await states())).toEqual(["waiting", "waiting", "waiting", "waiting"]);
});

test("a request that waits for the user makes room for the next one", { tags: ["REQ-6"] }, async () => {
  const folder = addExpert("stock", "Stock");
  const path = join(folder, "knowledge", "pear.md");
  const create = { by: STOCK, name: "create", args: { path, file_text: "Bags" } };
  await restartWith(
    { words: ["ok"], calls: [[ask("Count"), ask("Total")], create] },
    { parallelRequests: 1 },
  );
  await say(await createChat(), "Both");
  // The first one asks for a permission. The other one can begin and end in the meantime.
  await expect.poll(async () => (await requests()).flatMap(({ request }) => request!.approvals)).toHaveLength(1);
  await expect
    .poll(async () => (await requests()).filter(({ request }) => request!.unread))
    .toMatchObject([{ request: { approvals: [], state: "waiting" } }]);
});

test("a request that has not begun can be taken back", { tags: ["REQ-6", "EXPERT-15"] }, async () => {
  addExpert("stock", "Stock");
  const both = [ask("Count", { follow_up: true }), ask("Total", { follow_up: true })];
  const { reply, goOn } = held();
  await restartWith({ ...reply, calls: [both, finish] }, { parallelRequests: 1 });
  const id = await createChat();
  await say(id, "Both");
  await expect.poll(async () => Object.values(await states()).sort()).toEqual(["queued", "working"]);
  const waiting = (await requests()).find(({ request }) => request!.state === "queued")!;
  const [message] = (await see(waiting.id)).queue;
  const path = `${ORIGIN}/api/chats/${waiting.id}/queue/${message!.id}`;
  expect((await app.request(path, { method: "DELETE" })).ok).toBe(true);
  goOn();
  await settle();
  // tsukibito goes on without it.
  expect(rolesOf(await see(id)).slice(-2)).toEqual(["report", "assistant"]);
  expect(bodies(STOCK)).toHaveLength(2);
});

let runs = 0;
const { StreamMessageReader, StreamMessageWriter } = createRequire(import.meta.url)("vscode-jsonrpc/node") as { StreamMessageReader: { prototype: { listen: (callback: (message: unknown) => void) => unknown } }; StreamMessageWriter: { prototype: { write: (message: unknown) => Promise<void> } } };
const pending = new Map<unknown, string>();
const trace: string[] = [];
{
  const { listen } = StreamMessageReader.prototype;
  StreamMessageReader.prototype.listen = function (callback) {
    return listen.call(this, (message) => {
      const { id, method, error } = message as { id?: unknown; method?: string; error?: { message: string } };
      if (method === undefined) { trace.push(`${Date.now() % 1000000} < ${pending.get(id)} ${error?.message ?? ""}`); pending.delete(id); }
      else trace.push(`${Date.now() % 1000000} < ${method} ${JSON.stringify((message as { params?: unknown }).params ?? "").slice(0, 160)}`);
      callback(message);
    });
  };
  const { write } = StreamMessageWriter.prototype;
  StreamMessageWriter.prototype.write = function (message) {
    const { id, method } = message as { id?: unknown; method?: string };
    if (method !== undefined) { trace.push(`${Date.now() % 1000000} > ${method} ${JSON.stringify((message as { params?: unknown }).params ?? "").slice(0, 160)}`); if (id !== undefined) pending.set(id, method + " " + JSON.stringify((message as { params?: unknown }).params ?? "").slice(0, 200)); }
    return write.call(this, message);
  };
}
const seed = Number(process.env.JITTER ?? 0);
const pause = () => (Math.random() < 0.15 ? Math.random() * seed : 0);
if (seed) {
  const { listen } = StreamMessageReader.prototype;
  StreamMessageReader.prototype.listen = function (callback) {
    let last: Promise<unknown> = Promise.resolve();
    return listen.call(this, (message) => {
      const wait = pause();
      last = last.then(() => (wait ? new Promise((resolve) => setTimeout(resolve, wait)) : null)).then(() => callback(message));
    });
  };
  const { write } = StreamMessageWriter.prototype;
  StreamMessageWriter.prototype.write = function (message) {
    const self = this as { last?: Promise<unknown> };
    const wait = pause();
    const result = (self.last ?? Promise.resolve()).then(() => (wait ? new Promise((resolve) => setTimeout(resolve, wait)) : null)).then(() => write.call(this, message));
    self.last = result.catch(() => {});
    return result;
  };
}
test("work goes on after the app was closed", { tags: ["REQ-7", "CHAT-4"] }, async () => {
  addExpert("stock", "Stock");
  const run = ++runs;
  const begun = Date.now();
  const lines: string[] = [];
  const step = (name: string) => { lines.push(`${Date.now() - begun} ${name}`); writeFileSync(`/tmp/ci/bg-${process.pid}-${run}.txt`, lines.join("\n")); };
  trace.length = 0;
  const stuck = setTimeout(async () => {
    step("STUCK PENDING " + [...pending.values()].join(" | "));
    step("TRACE\n" + trace.slice(-150).join("\n"));
    step("STUCK busy=" + (await host.agent).busy + " requests=" + azure.requests.length);
    for (const chat of await get<ChatSummary[]>("/api/chats")) {
      step("CHAT " + JSON.stringify(chat));
      step("SEE " + JSON.stringify(await see(chat.id)));
    }
    step("OUTBOX " + readdirSync(home).join());
    for (const file of ["outbox.json", "requests.json"]) if (existsSync(join(home, file))) step(file + readFileSync(join(home, file), "utf8"));
  }, 9000);
  step(String.raw`await restartWith(`);
  await restartWith(
    { ...held().reply, calls: [[ask("Count"), ask("Total")]] },
    { parallelRequests: 1 },
  );
  step(String.raw`const id = await createChat();`);
  const id = await createChat();
  step(String.raw`await say(id, "Both");`);
  await say(id, "Both");
  step(String.raw`await expect.poll(async () => Object.values(await `);
  await expect.poll(async () => Object.values(await states()).sort()).toEqual(["queued", "working"]);
  step(String.raw`const working = (await requests()).find(({ request`);
  const working = (await requests()).find(({ request }) => request!.state === "working")!;
  step(String.raw`await watchUntil(working.id, (s) => s.messages.som`);
  await watchUntil(working.id, (s) => s.messages.some(({ role }) => role === "assistant"));
  step(String.raw`await say(id, "And then?");`);
  await say(id, "And then?");

  step(String.raw`await restartWith({ words: ["Here it is"], calls: `);
  await restartWith({ words: ["Here it is"], calls: [] });
  step(String.raw`await settle();`);
  await settle();
  step(String.raw`expect(Object.values(await states())).toEqual(["wa`);
  expect(Object.values(await states())).toEqual(["waiting", "waiting"]);
  step(String.raw`const { messages, queue } = await see(id);`);
  const { messages, queue } = await see(id);
  step(String.raw`expect(messages.map(({ text }) => text)).toContain`);
  expect(messages.map(({ text }) => text)).toContain("And then?");
  step(String.raw`expect(messages.at(-1)!.text).toBe("Here it is");`);
  expect(messages.at(-1)!.text).toBe("Here it is");
  step(String.raw`expect([...messages, ...queue].flatMap(({ results `);
  expect([...messages, ...queue].flatMap(({ results = [] }) => results.map(({ text }) => text))).toEqual([
    "Here it is",
    "Here it is",
  ]);
  // Whoever had begun is told to go on, the other one gets the request.
  const roles = await Promise.all((await requests()).map(async ({ id }) => rolesOf(await see(id)).join()));
  step(String.raw`expect(roles.some((each) => each.includes("resume"`);
  expect(roles.some((each) => each.includes("resume"))).toBe(true);
  step(String.raw`expect(roles).toContain("user,assistant");`);
  expect(roles).toContain("user,assistant");
  clearTimeout(stuck);
  step("end");
});

/** Copies a folder while the SDK works in it. Its temporary files can vanish at any time. */
function copyLive(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const [source, target] = [join(from, entry.name), join(to, entry.name)];
    try {
      if (entry.isDirectory()) copyLive(source, target);
      else if (!entry.isSocket()) cpSync(source, target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}

test("work goes on after a crash", { tags: ["REQ-7"] }, async () => {
  addExpert("stock", "Stock");
  const { reply, goOn } = held();
  await restartWith({ ...reply, calls: [ask("Count")] });
  await say(await createChat(), "Count");
  const id = await idOf("Count");
  await watchUntil(id, (s) => s.messages.some(({ role }) => role === "assistant"));

  // What is on the disk at this moment is all that a crash leaves.
  const copy = mkdtempSync(join(tmpdir(), "tsukibito-crash-"));
  onTestFinished(() => rmSync(copy, { recursive: true, force: true }));
  copyLive(home, copy);
  await host.stop();
  await removeFolder(home);
  cpSync(copy, home, { recursive: true });
  azure.requests.length = 0;
  goOn();
  await start();
  await settle();
  expect(bodies(STOCK).at(-1)).toContain("Please: Count");
  const state = await see(id);
  expect(rolesOf(state)).toContain("resume");
  expect(state).toMatchObject({ error: null });
  expect(state.messages.at(-1)!.text).toBe("abcde");
});

test("the app gives up a message that was cut off five times", { tags: ["REQ-7"] }, async () => {
  addExpert("stock", "Stock");
  const { reply, goOn } = held();
  await restartWith({ ...reply, calls: [ask("Count")] });
  const manager = await createChat();
  await say(manager, "Count");
  const id = await idOf("Count");
  await watchUntil(id, (s) => s.running);
  await host.stop();
  const outbox = join(home, "outbox");
  for (const name of readdirSync(outbox)) {
    const path = join(outbox, name);
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), attempts: 5 }));
  }
  goOn();
  await start();
  await settle();
  expect(await requests()).toMatchObject([{ request: { state: "waiting", problem: { code: "interrupted" } } }]);
  expect((await see(manager)).queue).toMatchObject([{ results: [{ state: "failed", problem: { code: "interrupted" } }] }]);
});
