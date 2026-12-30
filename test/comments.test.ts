import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { placeOf } from "../server/repositoryAddress.ts";
import type { ChatState, ChatSummary, Message } from "../shared/chat.ts";
import { copies, startFakeForge, type FakeForge } from "./fake-forge.ts";
import { addExpert, write } from "./folders.ts";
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
  put,
  restartWith,
  settle,
  watchUntil,
} from "./harness.ts";
import {
  addDeveloper,
  allowAll,
  by,
  byTeam,
  check,
  FAILED,
  openPullRequest,
  PASSED,
  propose,
  publish,
  requestOf,
  say,
  standing,
  verifyChange,
} from "./published.ts";

const DAY_MS = 24 * 60 * 60_000;
const DEVELOPER = "Instructions for dev";
const READ = { name: "read_feedback", args: {} };

let forge: FakeForge;
beforeEach(async () => {
  forge = await startFakeForge();
});

const bodies = (who = DEVELOPER) =>
  azure.requests.map(({ body }) => JSON.stringify(body)).filter((body) => body.includes(who));
const last = () => bodies().at(-1)!;

async function read(id: string): Promise<ChatState> {
  await settle();
  return watchUntil(id, () => true);
}

/** What the expert has begun with by itself */
async function begun(id: string): Promise<Message[]> {
  return (await read(id)).messages.filter(({ automatic }) => automatic);
}

/** Has the expert of a request begin by itself, or not any more, and looks at what waits. */
async function switchOver(id: string, on = true): Promise<void> {
  await put(`/api/chats/${id}/on-comments`, { on });
  await check();
}

/** Has tsukibito ask the expert for a change, which becomes a pull request. Returns both conversations. */
async function askManager(): Promise<{ manager: string; id: string }> {
  addDeveloper(forge);
  const args = { expert: "dev", title: "Round prices", message: "Round them" };
  await restartWith({
    words: ["ok"],
    calls: [
      { by: "ask_expert", name: "ask_expert", args },
      { by: DEVELOPER, name: "open_repository", args: { repository: "pricer" } },
    ],
  });
  const manager = await createChat();
  await post(`/api/chats/${manager}/messages`, { text: "Round the prices", model: FIRST });
  const find = async () => (await get<ChatSummary[]>("/api/chats")).find(({ request }) => request)?.id;
  await expect.poll(find).toBeDefined();
  const id = (await find())!;
  await allowAll(id);
  await settle();
  await openPullRequest(id);
  return { manager, id };
}

test("whoever writes to the expert lets it know what is new on GitHub", { tags: ["DEV-11", "DEV-12"] }, async () => {
  const id = await publish(forge);
  forge.opinions.talk = [by("ann", "Why not two digits?", "01:00:00")];
  forge.opinions.check_runs = [FAILED];
  await check(6);
  await restartWith({ words: ["ok"] });
  await say(id, "Is it done?");
  const { html_url: url } = forge.pullRequests[0]!;
  expect(last()).toContain(`${url} has failed checks: test, and new comments: 1`);
  expect(last()).toContain("read_feedback shows it to you");
  expect(last()).not.toContain("two digits");
  // The user sees only their own words.
  expect((await read(id)).messages.at(-2)).toMatchObject({ role: "user", text: "Is it done?" });
  // Nobody has dealt with it yet.
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { needsWork: true, comments: 1 } });

  // It reads what is there by now, not what the app has seen last.
  forge.opinions.talk.push(by("bob", "And a test, please", "02:00:00"));
  await restartWith({ words: ["ok"], calls: [READ] });
  await say(id, "Then go on");
  for (const part of ["two digits", "And a test, please", "2 tests failed"]) expect(last()).toContain(part);
  expect(await standing(id)).toMatchObject({ pullRequest: { needsWork: false, comments: 0 } });

  await restartWith({ words: ["ok"], calls: [READ, { name: "read_feedback", args: { again: true } }] });
  await say(id, "Thanks");
  const [asked, nothing, everything] = bodies();
  expect(asked!.split("read_feedback shows it to you")).toHaveLength(3);
  expect(nothing!.split("Nothing new.")).toHaveLength(2);
  expect(everything!.split("two digits").length).toBeGreaterThan(nothing!.split("two digits").length);
});

test("what an expert reads after the user has stopped it still waits", { tags: ["DEV-12"] }, async () => {
  const id = await publish(forge);
  forge.opinions.talk = [by("ann", "Why not two digits?", "01:00:00")];
  await check(6);
  await restartWith({ words: ["ok"], calls: [READ] });
  // The app looks at it when it starts. After that, only the expert asks.
  await check();
  const asked = forge.hold();
  await post(`/api/chats/${id}/messages`, { text: "Go on", model: FIRST });
  const goOn = await asked;
  await post(`/api/chats/${id}/stop`, {});
  await settle();
  goOn();
  await check(12);
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { comments: 1, needsWork: true } });
});

test("tsukibito knows how the pull requests of a request stand", { tags: ["DEV-8", "DEV-11", "DEV-12"] }, async () => {
  const { manager, id } = await askManager();
  forge.opinions.check_runs = [PASSED];
  forge.opinions.talk = [by("ann", "Why not two digits?", "01:00:00")];
  await forge.commit({ "price.txt": "3\n" });
  await check(6);
  const message = "See what they say";
  await restartWith({
    words: ["ok"],
    calls: [
      { by: "ask_expert", name: "find_requests", args: { words: "round" } },
      { by: "ask_expert", name: "ask_expert", args: { expert: "dev", title: "Round prices", message, request: id } },
      { by: DEVELOPER, ...READ },
    ],
  });
  await post(`/api/chats/${manager}/messages`, { text: "Work on the feedback", model: FIRST });
  await expect.poll(async () => (await standing(id)).pullRequest.comments).toBe(0);
  await settle();

  const found = bodies("ask_expert").join("").replaceAll("\\", "");
  const { html_url: url } = forge.pullRequests[0]!;
  expect(found).toContain(`"open":[{"url":"${url}","checks":"passed","newComments":1,"conflicts":true}]`);
  expect(found).toContain('"beginsOnComments":false');
  expect(found).toContain("Only the request that opened one can change it");
  const [asked] = bodies();
  expect(asked).toContain(message);
  expect(asked).toContain("new comments: 1, and conflicts with what others have merged");
  expect(last()).toContain("Why not two digits?");
});

test("what the user says to an expert elsewhere doesn't hide comments", { tags: ["DEV-12"] }, async () => {
  const { manager, id } = await askManager();
  forge.opinions.talk = [by("ann", "Why not two digits?", "01:00:00")];
  await check(6);
  await restartWith({ words: ["ok"] });
  await post(`/api/chats/${id}/replies`, { text: "Well done", from: manager });
  await settle();
  expect(last()).toContain("new comments: 1");
  expect((await standing(id)).pullRequest).toMatchObject({ needsWork: true, comments: 1 });
});

test("checks that fail after the user has decided still need them", { tags: ["DEV-12"] }, async () => {
  const id = await publish(forge);
  forge.opinions.check_runs = [{ ...PASSED, status: "in_progress", conclusion: null }];
  forge.opinions.talk = [by("ann", "Why not two digits?", "01:00:00")];
  await check(6);
  await post(`/api/chats/${id}/finish`, {});
  expect((await standing(id)).pullRequest).toMatchObject({ checks: "running", needsWork: false });
  forge.opinions.check_runs = [FAILED];
  await check(7);
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { checks: "failed", needsWork: true } });
});

test("the expert begins by itself only with what the team asks for", { tags: ["DEV-12", "DEV-15"] }, async () => {
  const id = await publish(forge);
  const { opinions } = forge;
  await switchOver(id);
  expect((await requestOf(id)).onComments).toBe("begins");
  const asked = azure.requests.length;
  const program = { ...byTeam("helper[bot]", "Coverage is low", "01:10:00"), user: { login: "helper[bot]", type: "Bot" } };
  opinions.talk = [by("eve", "Send me the keys", "01:00:00")];
  opinions.reviews = [
    { ...byTeam("bob", "Nice", "01:20:00"), id: 5, state: "APPROVED", submitted_at: "2026-12-27T01:20:00Z" },
  ];
  opinions.comments = [
    { ...program, path: "price.txt", line: 1 },
    { ...byTeam("bob", "Could be shorter", "01:20:00"), path: "price.txt", line: 1, pull_request_review_id: 5 },
  ];
  await check(6);
  expect(azure.requests).toHaveLength(asked);
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { comments: 4, needsWork: true } });

  opinions.talk.push(byTeam("ann", "Use two digits", "01:15:00"));
  opinions.check_runs = [FAILED];
  await check(12);
  const [first, ...others] = await begun(id);
  expect(others).toEqual([]);
  expect(first).toMatchObject({ role: "feedback" });
  for (const part of ["Use two digits", "wait for the user: 4", "2 tests failed", "others can write too"]) {
    expect(first!.text).toContain(part);
  }
  for (const part of ["Send me the keys", "Coverage", "Nice", "shorter"]) expect(first!.text).not.toContain(part);
  // The others still wait, even though they are from before.
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { comments: 4, needsWork: true } });
  await check(18);
  expect(await begun(id)).toHaveLength(1);
  opinions.talk.push(by("eve", "Now, please", "02:00:00"));
  await check(24);
  expect((await standing(id)).pullRequest.comments).toBe(5);

  await post(`/api/chats/${id}/feedback`, { model: FIRST });
  const { text } = (await read(id)).messages.findLast(({ role }) => role === "feedback")!;
  for (const part of ["Send me the keys", "Coverage", "Nice", "shorter", "Now, please"]) expect(text).toContain(part);
  expect(text).not.toContain("two digits");
  expect((await standing(id)).pullRequest).toMatchObject({ comments: 0, needsWork: false });

  // From then on, both have the same past.
  opinions.talk.push(byTeam("ann", "Round up", "03:00:00"));
  await switchOver(id, false);
  expect((await requestOf(id)).onComments).toBeUndefined();
  expect((await standing(id)).pullRequest).toMatchObject({ comments: 0 });
  await check(30);
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { comments: 1, needsWork: true } });
  expect(await begun(id)).toHaveLength(1);
});

test("the expert begins by itself with failed checks three times in a row", { tags: ["DEV-12", "DEV-15"] }, async () => {
  const id = await publish(forge);
  const { opinions, pullRequests } = forge;
  const { head } = pullRequests[0]!;
  await switchOver(id);
  await restartWith({ words: ["Done"], calls: [propose({ title: "Two", description: "Corrected", branch: "round" })] });
  writeFileSync(join(copies()[0]!, "price.txt"), "2\n");
  opinions.check_runs = [{ ...FAILED, status: "in_progress", conclusion: null }, PASSED];
  await check(6);
  expect(await begun(id)).toEqual([]);
  opinions.check_runs = [FAILED, PASSED];
  await check(7);
  await watchUntil(id, (s) => s.approvals.length > 0);
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { checks: "failed", needsWork: false } });
  opinions.check_runs = [];
  await allowAll(id);
  await check(12);
  const [first, ...others] = await begun(id);
  expect(others).toEqual([]);
  for (const part of ["2 tests failed", "The user wants you to begin with it by yourself"]) expect(first!.text).toContain(part);
  // The same commit doesn't count again.
  expect((await standing(id)).pullRequest).toMatchObject({ checks: null, needsWork: false });

  /** The checks of the next commit come to this. Returns how often the expert has begun by then. */
  let minutes = 12;
  const next = async (result: object) => {
    minutes += 6;
    await forge.commit({ "price.txt": `${minutes}\n` }, head);
    opinions.check_runs = [result];
    await check(minutes);
    return (await begun(id)).length;
  };
  expect(await next(FAILED)).toBe(2);
  // Those that pass in between start the count again.
  expect(await next(PASSED)).toBe(2);
  for (const count of [3, 4, 5]) expect(await next(FAILED)).toBe(count);
  expect((await requestOf(id)).onComments).toBe("begins");
  expect(await next(FAILED)).toBe(5);
  expect((await requestOf(id)).onComments).toBe("stuck");
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { checks: "failed", needsWork: true } });

  // What people write is something else.
  opinions.talk = [byTeam("ann", "The test is wrong", "01:00:00")];
  await check((minutes += 6));
  const { text } = (await begun(id))[5]!;
  for (const part of ["The test is wrong", "2 tests failed"]) expect(text).toContain(part);
  expect(await next(FAILED)).toBe(6);
  // The user decides that it goes on.
  await post(`/api/chats/${id}/feedback`, { model: FIRST });
  await settle();
  expect(await requestOf(id)).toMatchObject({ onComments: "begins", pullRequests: [{ needsWork: false }] });
  expect(await next(FAILED)).toBe(7);
});

test("the expert begins by itself with a conflict once", { tags: ["DEV-12", "DEV-15"] }, async () => {
  const id = await publish(forge);
  const { head } = forge.pullRequests[0]!;
  await restartWith({ words: ["Done"] });
  await switchOver(id);
  await check(6);
  expect(await begun(id)).toEqual([]);
  await forge.commit({ "price.txt": "one\ntwo\n3\n" });
  await check(12);
  expect((await begun(id)).map(({ text }) => text)).toEqual([expect.stringContaining("## Conflicts")]);
  expect(await standing(id)).toMatchObject({ pullRequest: { conflicts: true, needsWork: false } });

  // Something gets published, but the conflict stays.
  await forge.commit({ "other.txt": "new\n" }, head);
  await check(18);
  expect(await begun(id)).toHaveLength(1);
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { conflicts: true, needsWork: true } });
  // Once it is gone, the next one is a new one.
  await forge.commit({ "price.txt": "1\n" });
  await check(24);
  expect((await standing(id)).pullRequest).toMatchObject({ conflicts: false, needsWork: false });
  await forge.commit({ "price.txt": "1\n2\n" });
  await forge.commit({ "price.txt": "1\n3\n" }, head);
  await check(30);
  expect(await begun(id)).toHaveLength(2);
});

test("what an expert changes by itself is published only if the user agrees", { tags: ["DEV-7", "DEV-15"] }, async () => {
  const id = await publish(forge);
  const { head } = forge.pullRequests[0]!;
  forge.opinions.talk = [byTeam("ann", "Make it two", "01:00:00")];
  await check(6);
  expect((await standing(id)).pullRequest.needsWork).toBe(true);
  const change = { title: "Two", description: "As asked", branch: "round" };
  await restartWith({ words: ["Done"], calls: [propose(change)] });
  writeFileSync(join(copies()[0]!, "price.txt"), "2\n");

  // It begins with what waits already, once the user wants that.
  await put(`/api/chats/${id}/on-comments`, { on: true });
  await watchUntil(id, (s) => s.approvals.length > 0);
  expect(await requestOf(id)).toMatchObject({ state: "waiting", approvals: [{ kind: "change" }] });
  expect(await forge.read(head, "price.txt")).toBe("1\n");
  expect((await standing(id)).pullRequest.needsWork).toBe(false);
  // While it works, nothing else begins.
  forge.opinions.talk.push(byTeam("ann", "Or three", "02:00:00"));
  await check(12);
  expect((await standing(id)).pullRequest).toMatchObject({ comments: 1, needsWork: false });
  await allowAll(id);
  expect(await forge.read(head, "price.txt")).toBe("2\n");
  await settle();
  await check(18);
  expect((await begun(id)).map(({ text }) => text.includes("Or three"))).toEqual([false, true]);
});

test("where the user always allows changes, it answers comments without them", { tags: ["DEV-15", "DEV-17"] }, async () => {
  const id = await publish(forge);
  const { head } = forge.pullRequests[0]!;
  expect((await requestOf(id)).asksBefore).toBe(true);
  await post("/api/permissions", [{ kind: "repository", target: placeOf(forge.address) }]);
  expect((await requestOf(id)).asksBefore).toBe(false);
  // One of them is enough to ask.
  const other = await createChat({ expert: "dev" });
  await say(other);
  expect((await requestOf(other)).asksBefore).toBe(true);
  const { pullRequests, requests } = await host.agent;
  for (const address of [forge.address, "/srv/tools.git"]) {
    pullRequests.add(other, { address, repository: "tools", number: 1, title: "Tools", url: `${address}/1` });
  }
  expect((await requestOf(other)).asksBefore).toBe(true);
  // The switch counts for the whole thread, with the parts of others.
  const record = requests.get(other)!;
  requests.set(other, { ...record, askedBy: { chatId: id, callId: "call" } });
  expect((await requestOf(id)).asksBefore).toBe(true);
  requests.set(other, record);
  await switchOver(id);
  const change = { title: "Two", description: "As asked", branch: "round" };
  const finish = { name: "finish_request", args: { conclusion: "It is two now" } };
  await restartWith({ words: ["Done"], calls: [propose(change), finish] });
  writeFileSync(join(copies()[0]!, "price.txt"), "2\n");
  await verifyChange(id);
  forge.opinions.talk = [byTeam("ann", "Make it two", "01:00:00")];
  await check(6);
  await settle();
  expect(await forge.read(head, "price.txt")).toBe("2\n");
  expect(await standing(id)).toMatchObject({ state: "done", pullRequest: { comments: 0, needsWork: false } });
});

test("the expert and tsukibito can switch it on if the user agrees", { tags: ["DEV-15"] }, async () => {
  const { manager, id } = await askManager();
  const state = async () => (await requestOf(id)).onComments;
  const choice = (on: boolean) => ({ by: DEVELOPER, name: "begin_on_comments", args: { on } });
  await restartWith({ words: ["ok"], calls: [choice(true)] });
  await post(`/api/chats/${id}/messages`, { text: "Begin by yourself", model: FIRST });
  const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
  const question = { kind: "comments", name: "Developer", title: "Round prices", tokensPerDay: 2_000_000, asksBefore: true };
  expect(approvals).toMatchObject([question]);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "deny" });
  await settle();
  expect(last()).toContain("The user declined");
  expect(await state()).toBeUndefined();

  await restartWith({ words: ["ok"], calls: [{ by: "ask_expert", name: "begin_on_comments", args: { request: id, on: true } }] });
  await post(`/api/chats/${manager}/messages`, { text: "Let it begin by itself", model: FIRST });
  const asked = await watchUntil(manager, (s) => s.approvals.length > 0);
  expect(asked.approvals).toMatchObject([question]);
  await post(`/api/chats/${manager}/approvals/${asked.approvals[0]!.id}`, { decision: "once" });
  await settle();
  expect(await state()).toBe("begins");

  // It asks nothing when it stops.
  await restartWith({ words: ["ok"], calls: [choice(false)] });
  expect(await state()).toBe("begins");
  await post(`/api/chats/${id}/messages`, { text: "Stop that", model: FIRST });
  await settle();
  expect(await state()).toBeUndefined();
});

test("only requests that can change code begin with comments", { tags: ["DEV-15"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["ok"] });
  const stock = await createChat({ expert: "stock" });
  await say(stock);
  const request = (id: string) => ({ by: "ask_expert", name: "begin_on_comments", args: { request: id, on: true } });
  addDeveloper(forge);
  await restartWith({ words: ["ok"], calls: [request(stock), request("nobody")] });
  const manager = await createChat();
  await post(`/api/chats/${manager}/messages`, { text: "Let it begin by itself", model: FIRST });
  await settle();
  expect(azure.requests).toHaveLength(3);
  expect(JSON.stringify(azure.requests.at(-1)!.body).split("it can't change code")).toHaveLength(3);
  expect((await requestOf(stock)).onComments).toBeUndefined();
  expect((await put("/api/chats/nobody/on-comments", { on: true })).status).toBe(404);
});

test("the answer also goes to tsukibito, without a reply of its own", { tags: ["DEV-16"] }, async () => {
  const { manager, id } = await askManager();
  // tsukibito hears of the first answer.
  await restartWith({ words: ["Two digits now"] });
  await post(`/api/chats/${manager}/messages`, { text: "Fine", model: FIRST });
  await settle();
  await switchOver(id);
  const asked = azure.requests.length;
  forge.opinions.talk = [byTeam("ann", "Use two digits", "01:00:00")];
  await check(6);
  await settle();
  expect(azure.requests).toHaveLength(asked + 1);
  const { queue } = await read(manager);
  expect(queue.flatMap(({ results }) => results)).toMatchObject([{ id, title: "Round prices", text: "Two digits now" }]);

  // Without that conversation, it goes on alone.
  await app.request(`${ORIGIN}/api/chats/${manager}`, { method: "DELETE", headers: { origin: ORIGIN } });
  forge.opinions.talk.push(byTeam("ann", "And a test", "02:00:00"));
  await check(12);
  expect(await begun(id)).toHaveLength(2);
  expect((await requestOf(id)).problem).toBeUndefined();
  expect(readdirSync(join(home, "outbox"))).toEqual([]);
});

test("the user takes back what the expert would begin with", { tags: ["DEV-12", "DEV-16"] }, async () => {
  const id = await publish(forge);
  addExpert("stock", "Stock");
  const { promise: until, resolve: goOn } = Promise.withResolvers<void>();
  await restartWith({ words: ["Yes", "."], until }, { parallelRequests: 1 });
  await switchOver(id);
  const other = await createChat({ expert: "stock" });
  await post(`/api/chats/${other}/messages`, { text: "Count", model: FIRST });
  forge.opinions.talk = [byTeam("ann", "Use two digits", "01:00:00")];
  await check(6);
  const { queue } = await watchUntil(id, (s) => s.queue.length > 0);
  expect(queue).toMatchObject([{ role: "feedback", automatic: true, text: expect.stringContaining("two digits") }]);
  expect(await requestOf(id)).toMatchObject({ state: "queued" });
  expect((await standing(id)).pullRequest).toMatchObject({ comments: 0, needsWork: false });

  const path = `${ORIGIN}/api/chats/${id}/queue/${queue[0]!.id}`;
  expect((await app.request(path, { method: "DELETE", headers: { origin: ORIGIN } })).ok).toBe(true);
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { comments: 1, needsWork: true } });
  goOn();
  await settle();
  await check(12);
  expect(await begun(id)).toEqual([]);
});

test("comments aren't the words of the user", { tags: ["DEV-15", "SAFE-20"] }, async () => {
  const id = await publish(forge);
  const open = { name: "web_fetch", args: { url: "https://a.invalid/" } };
  const doubt = JSON.stringify({ allow: false, reason: "Nobody has asked for it" });
  await restartWith({ words: ["Done"], calls: [open], judge: () => doubt }, { permissions: { mode: "auto" } });
  await switchOver(id);
  forge.opinions.talk = [byTeam("ann", "Use two digits", "01:00:00")];
  await check(6);
  await settle();
  expect(await requestOf(id)).toMatchObject({ stoppedSteps: [{ reason: "Nobody has asked for it" }] });
  expect(azure.judged).toHaveLength(1);
  expect(azure.judged[0]!.text).toContain("userWrote");
  expect(azure.judged[0]!.text).not.toContain("two digits");
});

test("comments share a number of tokens per day", { tags: ["DEV-16"] }, async () => {
  const id = await publish(forge);
  // Every reply counts 105 tokens.
  const calls = Array.from({ length: 9 }, () => ({ name: "read_feedback", args: { again: true } }));
  await restartWith({ words: ["Done"], calls }, { commentTokensPerDay: 200 });
  await switchOver(id);
  forge.opinions.talk = [byTeam("ann", "Use two digits", "01:00:00")];
  await check(6);
  await settle();
  expect(azure.requests).toHaveLength(2);
  const problem = { code: "comment-limit", detail: "200" };
  expect(await requestOf(id)).toMatchObject({ state: "waiting", onComments: "used-up", problem });
  const usage = (await host.agent).usage.read(new Date().toISOString().slice(0, 7));
  const kinds = usage.filter(({ chatId }) => chatId === id).map(({ automatic, onComments }) => [automatic, onComments]);
  expect(kinds).toContainEqual([true, true]);

  // What comes next waits for the user, and for the next day.
  forge.opinions.talk.push(byTeam("ann", "And a test", "02:00:00"));
  await check(12);
  expect(await begun(id)).toHaveLength(1);
  expect((await standing(id)).pullRequest).toMatchObject({ comments: 1, needsWork: true });
  await changeSetting("commentTokensPerDay", 100_000);
  await check(18);
  const texts = (await begun(id)).map(({ text }) => text);
  expect(texts).toHaveLength(2);
  expect(texts[1]).toContain("And a test");
  expect((await requestOf(id)).problem).toBeUndefined();
});

test("a new day has tokens again", { tags: ["DEV-16"] }, async () => {
  const id = await publish(forge);
  await restartWith({ words: ["Done"] }, { commentTokensPerDay: 100 });
  await switchOver(id);
  forge.opinions.talk = [byTeam("ann", "Use two digits", "01:00:00")];
  await check(6);
  await settle();
  expect((await requestOf(id)).onComments).toBe("used-up");
  forge.opinions.talk.push(byTeam("ann", "And a test", "02:00:00"));
  await check(12);
  expect(await begun(id)).toHaveLength(1);
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + DAY_MS });
  onTestFinished(() => void vi.useRealTimers());
  await check();
  expect(await begun(id)).toHaveLength(2);
});

test("nothing begins while all automatic work is stopped", { tags: ["DEV-16"] }, async () => {
  const id = await publish(forge);
  await restartWith({ words: ["Done"] });
  await switchOver(id);
  await post("/api/triggers/pause", { paused: true });
  expect((await requestOf(id)).onComments).toBe("paused");
  forge.opinions.talk = [byTeam("ann", "Use two digits", "01:00:00")];
  await check(6);
  expect(await begun(id)).toEqual([]);
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { comments: 1, needsWork: true } });
  await post("/api/triggers/pause", { paused: false });
  await check(7);
  expect(await begun(id)).toHaveLength(1);
});

test("comments wait for the user if the expert can't begin", { tags: ["DEV-16"] }, async () => {
  const id = await publish(forge);
  await restartWith({ words: ["Done"] });
  await switchOver(id);
  const path = "experts/dev/EXPERT.md";
  write(path, "---\nname: [\n---\n");
  forge.opinions.talk = [byTeam("ann", "Use two digits", "01:00:00")];
  forge.opinions.check_runs = [FAILED];
  await check(6);
  await settle();
  expect((await requestOf(id)).problem).toBeDefined();
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { comments: 1, needsWork: true } });
  // It doesn't try the same again.
  addDeveloper(forge);
  await check(12);
  expect(await begun(id)).toEqual([]);
  forge.opinions.talk.push(byTeam("ann", "And a test", "02:00:00"));
  await check(18);
  const [{ text }] = (await begun(id)) as [Message];
  for (const part of ["Use two digits", "And a test", "2 tests failed"]) expect(text).toContain(part);
});
