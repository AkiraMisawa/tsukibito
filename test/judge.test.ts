import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { ChatState, ChatSummary, Decision } from "../shared/chat.ts";
import { parseConfig } from "../server/config.ts";
import { Judge } from "../server/judge.ts";
import { localDay } from "../shared/days.ts";
import { providerOf } from "../shared/models.ts";
import type { AlwaysAsked, Judged, JudgedHere, ShownJudged } from "../shared/permissions.ts";
import type { UsageReport } from "../shared/usage.ts";
import { ALLOWED, type FakeOptions } from "./fake-azure.ts";
import { addExpert } from "./folders.ts";
import {
  app,
  azure,
  createChat,
  FIRST,
  FIRST_NAME,
  get,
  home,
  host,
  ORIGIN,
  post,
  patch,
  restartWith,
  SECOND,
  SECOND_NAME,
  start,
  watchUntil,
  WITH_CLAUDE,
} from "./harness.ts";

const AUTO = { permissions: { mode: "auto" } };
const DOUBT = JSON.stringify({ allow: false, reason: "Nobody has asked for it" });
const SHOP = {
  command: process.execPath,
  args: [join(import.meta.dirname, "fake-mcp.mjs")],
  env: { READ_ONLY: "1", OTHERS: "1" },
};

const open = (url: string, by?: string) => ({ name: "web_fetch", args: { url }, ...(by && { by }) });
/** Only then the SDK of Copilot knows what the server says about its tools. */
const find = { name: "tool_search_tool", args: { pattern: "shop", query: "stock" } };
const look = (item: string) => ({ name: "shop-stock", args: { item } });
const change = (item: string) => ({ name: "shop-other0", args: { item } });

const send = (id: string, text: string) => post(`/api/chats/${id}/messages`, { text, model: FIRST });

type Talk = Pick<ChatState, "approvals"> & Pick<JudgedHere, "passed">;

/** Sends a message and answers every question the same way. Returns the questions and how much has passed. */
async function talk(id: string, text: string, decision: Decision = "once"): Promise<Talk> {
  await send(id, text);
  const approvals: ChatState["approvals"] = [];
  for (;;) {
    const isNew = (one: { id: string }) => approvals.every(({ id }) => id !== one.id);
    const state = await watchUntil(id, (s) => !s.running || s.approvals.some(isNew));
    if (!state.running) return { approvals, passed: state.judged.passed };
    for (const approval of state.approvals.filter(isNew)) {
      approvals.push(approval);
      await post(`/api/chats/${id}/approvals/${approval.id}`, { decision });
    }
  }
}

/** Saves that the judge has let pages of these sites pass, as often as it says. */
function savePages(sites: Record<string, number>): void {
  const all = Object.entries(sites).flatMap(([site, count]) =>
    Array.from({ length: count }, (_, page) => ({
      ...{ id: `${site}/${page}`, at: new Date().toISOString(), chatId: "gone", reason: "It only reads" },
      step: { kind: "page", url: `https://${site}/${page}`, site },
    })),
  );
  writeFileSync(join(home, "passed.json"), JSON.stringify(all));
}

const decided = () => get<ShownJudged[]>("/api/permissions/judged");

/** What the judge has read, without the way in which each SDK sends it */
function judged() {
  return azure.judged.map(({ model, text }) => {
    const found: string[] = [];
    JSON.parse(text, (_, value) => {
      if (typeof value === "string") found.push(...(/\{"userWrote".*\}/s.exec(value) ?? []));
      return value;
    });
    expect(found).toHaveLength(1);
    return { model, ...JSON.parse(found[0]!) };
  });
}

const restart = (options: Omit<FakeOptions, "words">, more: object = {}) =>
  restartWith({ words: ["ok"], ...options }, { ...AUTO, mcpServers: { shop: SHOP }, ...more });

test("the usual mode is the automatic one", { tags: ["SAFE-19"] }, () => {
  expect(parseConfig("{}").permissions).toEqual({ mode: "auto" });
});

test("what the judge lets pass goes ahead without a question", { tags: ["SAFE-1", "SAFE-2", "SAFE-19", "SAFE-21", "SAFE-23"] }, async () => {
  await restart({ calls: [open("https://a.invalid/guide"), find, look("pear"), look("apple"), change("pear")] });
  const id = await createChat();
  expect(await talk(id, "Order a pear, the guide says how")).toEqual({ approvals: [], passed: 3 });

  const model = WITH_CLAUDE ? "claude-haiku-5-5" : FIRST_NAME;
  const order = { model, userWrote: ["Order a pear, the guide says how"], passedOn: [] };
  expect(judged()).toEqual([
    { ...order, step: { opens: "https://a.invalid/guide" } },
    // A tool that only reads is judged once in a conversation.
    { ...order, step: { tool: "shop/stock", onlyReads: true, input: expect.stringContaining("pear") } },
    { ...order, step: { tool: "shop/other0", onlyReads: false, input: expect.stringContaining("pear") } },
  ]);
  // The conversation doesn't show what the judge was asked.
  expect(JSON.stringify(azure.requests.at(-1)!.body)).not.toContain("userWrote");
  expect(await get<ChatSummary[]>("/api/chats")).toMatchObject([{ id }]);

  const about = { chatId: id, reason: "You have asked for it", title: "Order a pear, the guide says how" };
  expect(await decided()).toMatchObject([
    { ...about, step: { kind: "tool", tool: "other0", readOnly: false } },
    { ...about, step: { kind: "tool", tool: "stock", readOnly: true } },
    { ...about, step: { kind: "page", url: "https://a.invalid/guide" } },
  ]);
  await host.stop();
  await start(AUTO);
  expect((await watchUntil(id, () => true)).judged).toEqual({ passed: 3, stopped: 0, open: [] });
  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE", headers: { origin: ORIGIN } });
  expect(await decided()).toEqual([]);
});

test("the user is asked if the judge gives no clear answer", { tags: ["SAFE-19"] }, async () => {
  const answers = ["Sure, go on", '{"allow": true}', '{"allow": false}', '{"allow": "yes", "reason": "x"}'];
  const calls = answers.map((_, index) => open(`https://a.invalid/${index}`));
  let next = 0;
  await restart({ calls, judge: () => answers[next++]! });
  const { approvals, passed } = await talk(await createChat(), "Look around");
  expect(approvals.map(({ doubt }) => doubt)).toEqual([null, null, null, null]);
  expect(passed).toBe(0);
  expect(await decided()).toEqual([]);
});

test("the model hears why the judge has stopped it, and the user isn't asked", { tags: ["SAFE-21", "SAFE-24"] }, async () => {
  await restart({ calls: [open("https://a.invalid/1"), change("pear")], judge: () => DOUBT });
  const id = await createChat();
  expect(await talk(id, "Look around")).toEqual({ approvals: [], passed: 0 });
  const heard = JSON.stringify(azure.requests.at(-1)!.body);
  expect(heard.match(/The app stopped this, not the user: Nobody has asked for it/g)).toHaveLength(2);

  const about = { reason: "Nobody has asked for it", stopped: "open" };
  expect(await decided()).toMatchObject([
    { ...about, step: { kind: "tool", tool: "other0" } },
    { ...about, step: { kind: "page", url: "https://a.invalid/1" } },
  ]);
  expect((await watchUntil(id, () => true)).judged).toMatchObject({
    ...{ passed: 0, stopped: 2 },
    open: [{ step: { url: "https://a.invalid/1" } }, { step: { tool: "other0" } }],
  });
});

test("the user is asked when the judge says no three times in a row", { tags: ["SAFE-24"] }, async () => {
  const no = (count: number) => Array<string>(count).fill(DOUBT);
  // The third no in a row is a question. What the user allows then starts the count anew.
  const answers = [...no(3), ...no(2), ALLOWED, ...no(2)];
  const calls = answers.map((_, index) => open(`https://a.invalid/${index}`));
  await restart({ calls, judge: () => answers.shift()! });
  const { approvals, passed } = await talk(await createChat(), "Look around");
  expect(approvals).toMatchObject([{ url: "https://a.invalid/2", doubt: "Nobody has asked for it" }]);
  expect(passed).toBe(1);
});

test("the user is asked at the twentieth no, also without three in a row", { tags: ["SAFE-24"] }, async () => {
  let count = 0;
  const pages = Array.from({ length: 29 }, (_, index) => open(`https://b.invalid/${index}`));
  await restart({ calls: pages, judge: () => (++count % 3 === 0 ? ALLOWED : DOUBT) });
  const { approvals } = await talk(await createChat(), "Look around", "deny");
  expect(approvals).toMatchObject([{ url: "https://b.invalid/28" }]);
});

test("a conversation suggests once to allow sites together", { tags: ["SAFE-1", "SAFE-21", "SAFE-29"] }, async () => {
  addExpert("stock", "Stock");
  const pages = [open("https://a.corp.invalid/", "Go one"), open("https://b.corp.invalid/", "Go two"), open("https://c.corp.invalid/", "Go four")];
  await restart({ calls: pages, judge: () => ALLOWED });
  await host.stop();
  savePages({ "a.corp.invalid": 9, "c.corp.invalid": 9 });
  await start({ ...AUTO });
  const id = await createChat({ expert: "stock" });
  await talk(id, "Go one");
  const offer = async () => (await watchUntil(id, (s) => !s.running)).judged.offer;
  expect(await offer()).toBeUndefined();
  await talk(id, "Go two");
  const suggested = { target: "*.corp.invalid", sites: ["a.corp.invalid", "b.corp.invalid", "c.corp.invalid"], pages: 20 };
  expect(await offer()).toEqual(suggested);
  expect((await post(`/api/chats/${id}/offer`, { answer: "allowed" })).status).toBe(204);
  expect(await offer()).toMatchObject({ target: "*.corp.invalid", answer: "allowed" });
  expect((await post(`/api/chats/${id}/offer`, { answer: "declined" })).status).toBe(409);

  await talk(id, "Go on");
  expect(await offer()).toBeUndefined();
  const before = azure.judged.length;
  await talk(await createChat(), "Go four");
  expect(azure.judged).toHaveLength(before);
});

test("the question about a page offers the sites next to it, unless there are doubts", { tags: ["SAFE-1", "SAFE-29"] }, async () => {
  const pages = [open("https://a.corp.invalid/", "Go one"), open("https://b.corp.invalid/", "Go two"), open("https://b.other.invalid/", "Go three")];
  await restart({ calls: pages, judge: () => "no idea" }, { permissions: { mode: "allowlist" } });
  expect((await talk(await createChat(), "Go one", "below")).approvals).toMatchObject([{ below: "*.corp.invalid" }]);
  expect((await talk(await createChat(), "Go two")).approvals).toEqual([]);
  expect(await get("/api/permissions")).toMatchObject([{ kind: "site", target: "*.corp.invalid", uses: 2 }]);
  await patch("/api/settings", { path: ["permissions"], value: { mode: "auto" } });
  const [asked] = (await talk(await createChat(), "Go three")).approvals;
  expect(asked).toMatchObject({ doubt: null, site: "b.other.invalid" });
  expect(asked).not.toHaveProperty("below");
});

test("what the user allows after it was stopped goes ahead once", { tags: ["SAFE-20", "SAFE-25"] }, async () => {
  const again = { by: "I allow this" };
  await restart({
    calls: [
      { ...change("pear"), by: "Go first" },
      { ...change("plum"), ...again },
      { ...change("pear"), ...again },
      { ...change("pear"), by: "Go second" },
    ],
    judge: () => DOUBT,
  });
  const id = await createChat();
  await talk(id, "Go first");
  const { judged: { open: [stopped] } } = await watchUntil(id, () => true);
  const allow = (ids: string[]) => post(`/api/chats/${id}/stopped-steps`, { ids, text: "I allow this" });
  expect((await allow([stopped!.id])).status).toBe(202);
  // It is for that step only. Another one that comes in its place is a question.
  const { approvals, judged: here } = await watchUntil(id, (s) => s.approvals.length > 0);
  expect(approvals).toMatchObject([{ tool: "other0", input: expect.stringContaining("plum"), doubt: "Nobody has asked for it" }]);
  expect(here.open).toEqual([]);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "once" });
  const { messages } = await watchUntil(id, (s) => !s.running);
  expect(messages.findLast(({ role }) => role === "user")).toMatchObject({
    text: "I allow this",
    quote: { text: expect.stringMatching(/^shop \/ other0\n[^]*pear/), allowed: true },
  });
  // The judge could take that for other steps, so it doesn't get it.
  expect(judged().at(-1)).toMatchObject({ userWrote: ["Go first"] });
  expect(await decided()).toMatchObject([{ stopped: "done" }]);
  expect((await allow([stopped!.id])).status).toBe(409);

  expect((await talk(id, "Go second")).approvals).toEqual([]);
  expect(judged().at(-1)).toMatchObject({ userWrote: ["Go first", "Go second"] });
  expect(await decided()).toMatchObject([{ stopped: "open" }, { stopped: "done" }]);
});

test("what was stopped can't be allowed any more once the work goes on", { tags: ["SAFE-25"] }, async () => {
  const calls = ["Go first", "Go second"].map((by) => open(`https://a.invalid/${by.slice(3)}`, by));
  await restart({ calls, judge: () => DOUBT });
  const id = await createChat();
  const stopped = async () => (await watchUntil(id, (s) => !s.running)).judged.open.map(({ step }) => step);
  await talk(id, "Go first");
  // It is still there after a restart.
  await host.stop();
  await start(AUTO);
  expect(await stopped()).toMatchObject([{ url: "https://a.invalid/first" }]);
  await talk(id, "Go second");
  expect(await stopped()).toMatchObject([{ url: "https://a.invalid/second" }]);
  const [now, before] = await decided();
  expect([now, before]).toMatchObject([{ stopped: "open" }, { stopped: "over" }]);
  const allow = (ids: string[]) => post(`/api/chats/${id}/stopped-steps`, { ids, text: "I allow this" });
  expect((await allow([now!.id, before!.id])).status).toBe(409);
});

test("what the agent got on without isn't needed until it tries that again", { tags: ["SAFE-24", "SAFE-25"] }, async () => {
  const page = "https://a.invalid/";
  const calls = [
    ...[change("pear"), open(page)].map((call) => ({ ...call, by: "Go first" })),
    ...[change("pear"), open(page), change("pear")].map((call) => ({ ...call, by: "Go second" })),
  ];
  await restart({ calls, judge: (text) => (text.includes("other0") ? DOUBT : ALLOWED) });
  const id = await createChat();
  const needed = async () => (await watchUntil(id, (s) => !s.running)).judged.open.map(({ step }) => step);
  await talk(id, "Go first");
  expect(await needed()).toEqual([]);
  // The record of the conversation still has it, and the user can allow it there.
  const [passed, skipped] = await get<Judged[]>(`/api/chats/${id}/judged-steps`);
  expect([passed, skipped]).toMatchObject([{ step: { url: page } }, { stopped: "skipped", step: { tool: "other0" } }]);

  await talk(id, "Go second");
  expect(await needed()).toMatchObject([{ tool: "other0" }]);
  // The judge has heard of it once for each message.
  expect(judged().filter(({ step }) => step.tool === "shop/other0")).toHaveLength(2);
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("The user sees this below your reply now");
  expect(await decided()).toMatchObject([{ step: { url: page } }, { stopped: "open" }, { step: { url: page } }, { stopped: "over" }]);
});

test("the user can have the app always ask", { tags: ["SAFE-22", "SAFE-26"] }, async () => {
  const says = ["Go first", "Go second", "Go third", "Go fourth"];
  await restart({ calls: says.flatMap((by) => [{ ...find, by }, { ...look("pear"), by }, { ...change("pear"), by }]) });
  const id = await createChat();
  const ask = (asked: AlwaysAsked) => post("/api/permissions/asked", asked);
  const asksAbout = async (text: string, decision: Decision) =>
    (await talk(id, text, decision)).approvals.map((one) => [one.kind === "tool" && one.tool, one.eachTime]);

  expect(await asksAbout("Go first", "once")).toEqual([]);
  await post("/api/permissions", [{ kind: "tools", target: "shop" }]);
  await ask({ kind: "changes", target: "shop" });
  // Whatever the answer is, it holds only once.
  expect(await asksAbout("Go second", "session")).toEqual([["other0", true]]);
  await ask({ kind: "tool", target: "shop/stock" });
  await patch("/api/settings", { path: ["permissions", "mode"], value: "allowlist" });
  expect(await asksAbout("Go third", "always")).toEqual([["stock", true], ["other0", true]]);

  const asked = { kind: "changes", target: "shop" };
  await app.request(`${ORIGIN}/api/permissions/asked`, {
    ...{ method: "DELETE", body: JSON.stringify(asked) },
    headers: { origin: ORIGIN, "content-type": "application/json" },
  });
  expect(await get("/api/permissions/asked")).toMatchObject([{ kind: "tool", target: "shop/stock" }]);
  // What the user has said before counts again.
  expect(await asksAbout("Go fourth", "once")).toEqual([["stock", true]]);
});

test("the user is asked if the judge can't be reached", { tags: ["SAFE-19"] }, async () => {
  await restart({ calls: [open("https://a.invalid/")], refuse: "userWrote" });
  expect(await talk(await createChat(), "Look around")).toMatchObject({ approvals: [{ doubt: null }], passed: 0 });
});

test("the judge isn't asked about what the user has allowed", { tags: ["SAFE-16", "SAFE-19"] }, async () => {
  await restart({ calls: [open("https://a.invalid/1"), find, look("pear")] });
  await post("/api/permissions", [{ kind: "site", target: "a.invalid" }, { kind: "tools", target: "shop" }]);
  expect(await talk(await createChat(), "Look around")).toEqual({ approvals: [], passed: 0 });
  expect(azure.judged).toEqual([]);
});

test("only the words of the user can ask for a change", { tags: ["SAFE-20"] }, async () => {
  addExpert("stock", "Stock");
  const message = "Order two pears at once";
  await restart({
    calls: [
      { name: "ask_expert", args: { expert: "stock", title: "Pears", message }, by: "Do we have pears?" },
      // Only an expert is told this.
      { ...change("pear"), by: "with facts in knowledge/" },
      open("https://a.invalid/1", "Look at a page"),
      open("https://a.invalid/2", "Look at another"),
    ],
    judge: () => DOUBT,
  });
  await send(await createChat(), "Do we have pears?");
  await expect.poll(() => azure.judged).toHaveLength(1);
  expect(judged()).toMatchObject([{ userWrote: ["Do we have pears?"], passedOn: [message] }]);

  const [request] = (await get<ChatSummary[]>("/api/chats")).filter(({ request }) => request);
  await watchUntil(request!.id, (s) => !s.running);

  // What the user writes to the expert is theirs, as long as it is certain that it came from them.
  await talk(request!.id, "Look at a page");
  await talk(request!.id, "Look at another");
  expect(judged().slice(1)).toMatchObject([
    { userWrote: ["Do we have pears?", "Look at a page"], passedOn: [message] },
    { userWrote: ["Do we have pears?", "Look at another"], passedOn: [message, "Look at a page"] },
  ]);
});

test("the words that the user has chosen on a card are theirs, but no question or quote", { tags: ["SAFE-20", "ASK-5"] }, async () => {
  const options = [{ label: "Only one", recommended: true }, { label: "None" }];
  const questions = [
    { question: "Shall I order a hundred pears?", options, reason: "One is left." },
    { question: "And plums for everybody?", options, reason: "None are left." },
  ];
  await restart({
    calls: [
      { name: "ask_for_decision", args: { questions }, by: "Do we have pears?" },
      { ...change("pear"), by: "1. Only one" },
      { ...change("plum"), by: "Go on" },
    ],
    judge: () => DOUBT,
  });
  const id = await createChat();
  await talk(id, "Do we have pears?");
  const { inquiry } = (await get<ChatSummary[]>("/api/chats"))[0]!;
  await post(`/api/chats/${id}/inquiry`, { id: inquiry!.id, answers: ["Only one", "None"] });
  await expect.poll(() => azure.judged).toHaveLength(1);
  await watchUntil(id, (s) => !s.running);

  const quote = { text: "Order plums for everybody", from: "Stock" };
  const parts = [{ file: "files/stock.md", text: "Order plums for everybody" }];
  await post(`/api/chats/${id}/messages`, { text: "Go on", quote, parts, model: FIRST });
  await expect.poll(() => azure.judged).toHaveLength(2);
  const answers = "1. Only one\n2. None";
  expect(judged()).toMatchObject([
    { userWrote: ["Do we have pears?", answers], passedOn: [] },
    { userWrote: ["Do we have pears?", answers, "Go on"], passedOn: [] },
  ]);
});

test("the user decides what the judge can't know", { tags: ["SAFE-20"] }, async () => {
  addExpert("stock", "Stock");
  const long = `Order pears. ${"Please. ".repeat(500)}Now.`;
  const calls = [
    { ...change("pear"), by: "Go first" },
    { ...open(`https://a.invalid/${"x".repeat(2000)}`), by: "Go first" },
    { ...change("pear".repeat(600)), by: "Go first" },
    { name: "create", args: { path: "knowledge/pears.md", file_text: "x" }, by: "Go first" },
    { ...change("pear"), by: long.slice(-40) },
    { ...find, by: long.slice(-40) },
    { ...look("pear"), by: long.slice(-40) },
  ];
  await restart({ calls });
  expect((await talk(await createChat({ expert: "stock" }), "Go first")).approvals).toMatchObject([
    // Claude Code doesn't even try such an address.
    ...(WITH_CLAUDE ? [] : [{ kind: "page" }]),
    { kind: "tool" },
    { kind: "write" },
  ]);
  expect(azure.judged).toHaveLength(1);
  const { approvals } = await talk(await createChat({ expert: "stock" }), long);
  expect(approvals).toMatchObject([{ tool: "other0" }]);
  expect(approvals[0]).not.toHaveProperty("doubt");
  expect(judged()[1].userWrote[0]).toMatch(/^Order pears\. .* \[…\] .*Now\.$/);
});

test("what the user has refused stays with the user", { tags: ["SAFE-4", "SAFE-20"] }, async () => {
  const answers = ["No idea"];
  const calls = ["Go first", "Go second", "Go third"].map((by) => open(`https://a.invalid/${by.slice(3)}`, by));
  await restart({ calls, judge: () => answers.pop() ?? ALLOWED });
  const id = await createChat();
  expect((await talk(id, "Go first", "deny")).approvals).toMatchObject([{ doubt: null }]);
  expect((await talk(id, "Go second", "deny")).approvals).toHaveLength(1);
  await host.stop();
  await start(AUTO);
  expect((await talk(id, "Go third", "once")).approvals).toHaveLength(1);
  expect(azure.judged).toHaveLength(1);
});

test("automatic work counts as what the user has set up", { tags: ["SAFE-20"] }, async () => {
  addExpert("stock", "Stock");
  await restart({ calls: [change("pear")] });
  const trigger = {
    ...{ expert: "stock", title: "Pears", message: "Order a pear every day", enabled: true },
    ...{ when: { kind: "schedule", time: "08:00", days: [1] }, maxRunsPerDay: 1, maxTokens: 100_000 },
  };
  await post("/api/triggers", trigger);
  const { triggers: [{ id }] } = await get<{ triggers: [{ id: string }] }>("/api/triggers");
  await post(`/api/triggers/${id}/run`, {});
  await expect.poll(() => azure.judged).toHaveLength(1);
  expect(judged()).toMatchObject([{ userWrote: ["Order a pear every day"] }]);
});

test("the judge doesn't see secrets", { tags: ["SAFE-13", "SAFE-19"] }, async () => {
  await restart({ calls: [open("https://a.invalid/")] });
  const token = "ghp_" + "Ab3dE6gH9jKl2nOp5rSt8vWx1zAb4dEf7hJk";
  await talk(await createChat(), `Look around with ${token}`);
  expect(judged()).toMatchObject([{ userWrote: ["Look around with …"] }]);
  expect(await get("/api/secrets")).toHaveLength(1);
});

test("nobody but the user decides in the other mode", { tags: ["SAFE-22"] }, async () => {
  await restart({ calls: ["Go first", "Go second", "Go third"].flatMap((by) => [{ ...find, by }, { ...look("pear"), by }]) });
  const id = await createChat();
  expect((await talk(id, "Go first")).approvals).toEqual([]);
  await patch("/api/settings", { path: ["permissions", "mode"], value: "allowlist" });
  expect((await talk(id, "Go second")).approvals).toMatchObject([{ kind: "tool" }]);
  expect(azure.judged).toHaveLength(1);
  await patch("/api/settings", { path: ["permissions", "mode"], value: undefined });
  expect((await talk(id, "Go third")).approvals).toEqual([]);
});

test("the judge can be another model, and what it uses is counted", { tags: ["SAFE-21"] }, async () => {
  const permissions = { mode: "auto", model: SECOND };
  await restart({ calls: [open("https://a.invalid/")] }, { permissions });
  const id = await createChat();
  await talk(id, "Look around");
  expect(azure.judged.map(({ model }) => model)).toEqual([SECOND_NAME]);
  const { records } = await get<UsageReport>(`/api/usage?month=${localDay(new Date()).slice(0, "yyyy-mm".length)}`);
  const used = records.map(({ chatId, model, input }) => ({ chatId, model, input }));
  // Only Copilot reports credits.
  expect(records.every(({ unreported }) => unreported === undefined)).toBe(true);
  expect(used).toHaveLength(2);
  expect(used).toContainEqual({ chatId: id, model: WITH_CLAUDE ? SECOND_NAME : "gpt-4.1", input: 100 });
});

test("without a choice, the judge is a small model that was tried", { tags: ["SAFE-23"] }, async () => {
  const offered = ["auto", "gpt-5.5", "claude-haiku-5.5", "azure/gpt-5", "claude/opus", "claude/haiku"];
  const judgeOf = async (model: string, ids: string[], chosen?: string) => {
    const asked: string[] = [];
    const judge = new Judge({
      settings: () => ({ mode: "auto", model: chosen }),
      models: async () => ({ options: ids.map((id) => ({ id, name: id, provider: providerOf(id), efforts: [] })), problems: [] }),
      ask: async (prompt) => (asked.push(prompt.model), { text: ALLOWED, used: [] }),
      closestEffort: async () => null,
      withoutSecrets: (text) => text,
      orderOf: async () => ({ user: ["Look around"], passedOn: [] }),
      count: () => {},
    });
    const page = { kind: "page", url: "https://a.invalid/", site: "a.invalid" } as const;
    expect(await judge.decide(page, { id: "a", model }, new AbortController().signal)).toMatchObject({ decision: "allow" });
    return asked;
  };
  expect(await judgeOf("auto", offered)).toEqual(["claude-haiku-5.5"]);
  expect(await judgeOf("claude/opus", offered)).toEqual(["claude/haiku"]);
  // It doesn't go to a supplier that the conversation doesn't use.
  expect(await judgeOf("azure/gpt-5", offered)).toEqual(["azure/gpt-5"]);
  expect(await judgeOf("auto", ["auto", "claude/haiku"])).toEqual(["auto"]);
  expect(await judgeOf("auto", offered, "gpt-5.5")).toEqual(["gpt-5.5"]);
});

test("stopping a reply stops the judge, too", { tags: ["CHAT-2", "SAFE-19"] }, async () => {
  await restart({ calls: [open("https://a.invalid/")], judgeDelayMs: 20_000 });
  const id = await createChat();
  await send(id, "Look around");
  await expect.poll(() => azure.judged).toHaveLength(1);
  await post(`/api/chats/${id}/stop`, {});
  expect(await watchUntil(id, (s) => !s.running)).toMatchObject({ approvals: [], judged: { passed: 0, stopped: 0 } });
});
