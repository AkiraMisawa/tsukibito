import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { eventTranslator } from "../server/copilot/events.ts";
import { withCost } from "../server/usageLog.ts";
import { localDay } from "../shared/days.ts";
import { en } from "../shared/locales/en.ts";
import type { ChatSummary, Usage } from "../shared/chat.ts";
import type { PricedUsage, UsageReport } from "../shared/usage.ts";
import { coveredByPlan, formatRoughly, formatSpent, spent, usageBars, usageTable } from "../web/usageTable.ts";
import { NOWHERE, signInAs, startFakeGitHub } from "./fake-github.ts";
import {
  app,
  createChat,
  FIRST,
  get,
  home,
  ORIGIN,
  post,
  restartWith,
  SECOND,
  settle,
  watchUntil,
  WITH_CLAUDE,
} from "./harness.ts";

const today = localDay(new Date());
const MONTH = today.slice(0, "yyyy-mm".length);
const report = () => get<UsageReport>(`/api/usage?month=${MONTH}`);

async function ask(id: string, model = FIRST) {
  const { messages } = await watchUntil(id, () => true);
  await post(`/api/chats/${id}/messages`, { text: "Please", model });
  await watchUntil(id, (s) => !s.running && s.messages.length >= messages.length + 2);
  await settle();
}

function addExpert() {
  mkdirSync(join(home, "experts", "stock"), { recursive: true });
  writeFileSync(
    join(home, "experts", "stock", "EXPERT.md"),
    "---\nname: Stock keeper\ndescription: Checks the stock\n---\n",
  );
}

test("records what was used per conversation, expert and model, also after the conversation is gone", { tags: ["USAGE-2"] }, async () => {
  addExpert();
  const args = { expert: "stock", title: "Count", message: "Count" };
  await restartWith({ words: ["Yes"], calls: [{ name: "ask_expert", args }] });
  const id = await createChat();
  await ask(id);
  await ask(id, SECOND);

  const [first, second] = WITH_CLAUDE
    ? ["claude-opus-5-6", "claude-sonnet-5-6"]
    : ["gpt-5", "gpt-4.1"];
  const supplier = WITH_CLAUDE
    ? { provider: "claude", cost: expect.any(Number), dollars: expect.any(Number) }
    : { provider: "azure", cost: null };
  const common = { day: today, automatic: false, credits: 0, ...supplier };
  const once = { input: 100, cached: 80, output: 5 };
  const twice = { input: 200, cached: 160, output: 10 };
  const { months, records } = await report();
  expect(months).toEqual([MONTH]);
  expect(records).toHaveLength(3);
  const request = expect.not.stringMatching(id);
  for (const record of [
    { chatId: id, expert: null, model: first, ...twice },
    { chatId: id, expert: null, model: second, ...once },
    { chatId: request, expert: "stock", model: first, ...once },
  ]) {
    expect(records).toContainEqual({ ...common, ...record });
  }

  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE" });
  expect((await report()).records).toEqual(records);
});

test("notes what each reply has used, also of an expert, until the conversation is deleted", { tags: ["USAGE-7"] }, async () => {
  addExpert();
  const args = { expert: "stock", title: "Count", message: "Count" };
  await restartWith({ words: ["Yes"], calls: [{ name: "ask_expert", args }] });
  const id = await createChat();
  await ask(id);
  await ask(id, SECOND);
  const request = (await get<ChatSummary[]>("/api/chats")).find(({ request }) => request)!.id;
  const usage = (chat: string, reply: number) => get<Usage | null>(`/api/chats/${chat}/replies/${reply}/usage`);
  const [first, second] = WITH_CLAUDE
    ? ["claude-opus-5-6", "claude-sonnet-5-6"]
    : ["first", "second"];
  // Asking the expert took a request to the model of its own.
  const asking = { input: 200, cached: 160, output: 10, models: [first] };
  const once = { input: 100, cached: 80, output: 5 };
  expect(await usage(id, 1)).toMatchObject(asking);
  expect(await usage(id, 2)).toMatchObject({ ...once, models: [second] });
  expect(await usage(request, 1)).toMatchObject({ ...once, models: [first] });
  expect(await usage(id, 3)).toBeNull();

  await restartWith({ words: ["Yes"] });
  await ask(id);
  expect(await usage(id, 1)).toMatchObject(asking);
  expect(await usage(id, 3)).toMatchObject({ ...once, models: [first] });
  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE" });
  expect(await usage(id, 1)).toBeNull();
});

test.skipIf(WITH_CLAUDE)("knows the cost where a price is set", { tags: ["USAGE-3"] }, async () => {
  await restartWith({ words: ["Yes"] }, { prices: { "gpt-5": { input: 10, cached: 1, output: 100 } } });
  await ask(await createChat());
  // 20 new, 80 cached and 5 received tokens
  expect((await report()).records).toMatchObject([{ cost: (20 * 10 + 80 * 1 + 5 * 100) / 1_000_000 }]);
});

test("counts an AI credit of Copilot as one cent", { tags: ["USAGE-3"] }, () => {
  const tokens = { input: 100, cached: 80, output: 5 };
  const chat = { chatId: "a", expert: null, automatic: false, day: today };
  const record = { ...chat, ...tokens, model: "x", provider: "copilot" as const, credits: 50 };
  expect(withCost(record, {}).cost).toBe(0.5);
});

test.skipIf(WITH_CLAUDE)("doesn't take a missing amount of Copilot for nothing", { tags: ["USAGE-4"] }, async () => {
  const credits = [null, 0.5, 0];
  await startFakeGitHub(() => credits.shift()!);
  signInAs("one");
  await restartWith({ words: ["Yes"] }, NOWHERE);
  const id = await createChat({ model: "gpt-x" });
  const usage = async () => (await watchUntil(id, () => true)).usage;
  await ask(id, "gpt-x");
  expect(await usage()).toMatchObject({ credits: 0, unreported: 1 });
  expect((await report()).records).toMatchObject([{ provider: "copilot", unreported: 1, cost: null }]);

  // A reply that costs nothing is something else.
  await ask(id, "gpt-x");
  await ask(id, "gpt-x");
  expect(await usage()).toMatchObject({ credits: 0.5, unreported: 1 });
  expect((await report()).records).toMatchObject([{ unreported: 1, cost: 0.005 }]);
  await restartWith({ words: ["Yes"] }, NOWHERE);
  expect(await usage()).toMatchObject({ credits: 0.5, unreported: 1 });

  // Azure OpenAI has no credits, so none are missing.
  const other = await createChat();
  await ask(other);
  await restartWith({ words: ["Yes"] }, NOWHERE);
  expect((await watchUntil(other, () => true)).usage).not.toHaveProperty("unreported");
  expect((await report()).records.at(-1)).not.toHaveProperty("unreported");
});

test("a summary by Copilot has an unknown cost", { tags: ["USAGE-4"] }, () => {
  const summary = (selectedModel: string) => {
    const translate = eventTranslator(() => null);
    translate({ type: "session.start", data: { selectedModel } } as never);
    const compactionTokensUsed = { model: "gpt-x", inputTokens: 100, outputTokens: 5 };
    return translate({ type: "session.compaction_complete", data: { compactionTokensUsed } } as never);
  };
  expect(summary("auto")).toMatchObject([{ type: "used", usage: { credits: 0, unreported: 1 } }]);
  expect(summary("azure/gpt-5")).toMatchObject([{ type: "used", usage: { credits: 0 } }]);
  expect(summary("azure/gpt-5")).not.toMatchObject([{ usage: { unreported: 1 } }]);
});

test("every sum says that a cost is missing in it", { tags: ["USAGE-4", "USAGE-1"] }, () => {
  const base = { day: today, model: "x", provider: "copilot", automatic: false, input: 10, cached: 0, output: 0 } as const;
  const records = [
    { ...base, chatId: "a", expert: null, credits: 50 },
    { ...base, chatId: "b", expert: "dev", credits: 100, unreported: 2 },
    { ...base, chatId: "c", expert: "stock", credits: 0, unreported: 1 },
  ].map((record) => withCost(record, {}));
  const names = { texts: en, chats: [], experts: [], projects: [] };
  const { columns, rows } = usageTable(records, "expert", names);
  expect(columns.at(-1)!.header).toBe("Replies of unknown cost");
  expect(rows.map(({ numbers }) => numbers)).toEqual([
    [null, 1, 1, 0, 10, 2],
    [null, 0.5, 0.5, 0, 10, 0],
    [null, null, null, 0, 10, 1],
  ]);
  const total = (some: PricedUsage[]) => formatSpent(spent(some), en, "en", "exact");
  expect(records.map((record) => total([record]))).toEqual(["$0.50", "$1.00+", "10 tokens"]);
  expect(total(records)).toBe("$1.50+");
  // Bars in dollars would show too little.
  expect(usageBars(records, names).inDollars).toBe(false);
  expect(usageBars([records[0]!], names).inDollars).toBe(true);
});

test("counts Claude at the prices of the API, but as nothing if a plan covers it", { tags: ["CLAUDE-5"] }, () => {
  const tokens = { input: 100, cached: 80, output: 5, credits: 0 };
  const chat = { chatId: "a", expert: null, automatic: false, day: today };
  const record = { ...chat, ...tokens, model: "x", provider: "claude" as const, dollars: 0.5 };
  expect(withCost(record, {}).cost).toBe(0.5);
  const covered = withCost({ ...record, plan: true }, {});
  expect(covered).toMatchObject({ cost: 0, dollars: 0.5 });
  expect(coveredByPlan([withCost(record, {}), covered])).toBe(0.5);
});

test("a rough number of tokens has two digits, in the units of the language", { tags: ["USAGE-6"] }, () => {
  const counts = [0, 14, 692, 1000, 1940, 9950, 28_236, 99_500, 149_500, 999_499, 1_234_567, 12_345_678];
  const rough = (language: string) => counts.map((count) => formatRoughly(count, language));
  expect(rough("en")).toEqual(["0", "14", "690", "1K", "1.9K", "10K", "28K", "100K", "150K", "1M", "1.2M", "12M"]);
  // Languages of East Asia count in units of 10,000.
  const units = (text: string) => text.replaceAll("\u4e07", "*");
  expect(rough("ja").map(units)).toEqual(
    ["0", "14", "690", "1,000", "1,900", "1*", "2.8*", "10*", "15*", "100*", "120*", "1,200*"],
  );

  const tokens = { tokens: 28_236, cost: null, complete: true };
  expect(formatSpent(tokens, en, "en", "rough")).toBe("28K tokens");
  expect(formatSpent(tokens, en, "en", "exact")).toBe("28,236 tokens");
  // Money is short, and what counts in the end.
  expect(formatSpent({ ...tokens, cost: 1234.56 }, en, "en", "rough")).toBe("$1,234.56");
});

test("refuses a month that is not one", { tags: ["SAFE-11"] }, async () => {
  expect((await app.request(`${ORIGIN}/api/usage?month=../config`)).status).toBe(400);
});

test("adds up by expert, project, conversation, model or day", { tags: ["USAGE-1"] }, () => {
  const base = { cached: 0, credits: 0, provider: "copilot", output: 0 } as const;
  const records: PricedUsage[] = [
    { ...base, day: "2026-12-02", chatId: "a", expert: null, model: "x", automatic: false, input: 10, cost: 1 },
    { ...base, day: "2026-12-02", chatId: "b", expert: "dev", project: "move", model: "x", automatic: false, input: 20, cost: 2 },
    { ...base, day: "2026-12-01", chatId: "c", expert: "dev", model: "y", automatic: true, input: 40, cost: 4 },
    { ...base, day: "2026-12-01", chatId: "c", expert: "dev", model: "z", automatic: true, input: 80, cost: null },
  ];
  const experts = [{ id: "dev", name: "Development" }];
  const projects = [{ id: "move", name: "Move the stock" }];
  const chats = [{ id: "b", title: "Fix it", updatedAt: "", startedAt: "" }];
  const rows = (by: Parameters<typeof usageTable>[1]) =>
    usageTable(records, by, { texts: en, chats, experts, projects }).rows.map(({ texts, numbers }) => [
      ...texts.slice(0, -4),
      ...numbers.slice(-4),
    ]);

  // The cost in total, of the user's requests and of automatic work, and then the tokens
  expect(rows("expert")).toEqual([
    ["Development", 6, 2, 4, 140],
    ["tsukibito", 1, 1, 0, 10],
  ]);
  expect(rows("project")).toEqual([
    ["Without a project", 5, 1, 4, 130],
    ["Move the stock", 2, 2, 0, 20],
  ]);
  expect(usageTable(records, "project", { texts: en, chats, experts, projects: [] }).rows[1]!.texts[0]).toBe("move");
  expect(rows("chat")).toEqual([
    ["Deleted conversation", "Development", 4, 0, 4, 120],
    ["Fix it", "Development", 2, 2, 0, 20],
    ["Deleted conversation", "tsukibito", 1, 1, 0, 10],
  ]);
  expect(rows("model").map(([model]) => model)).toEqual(["y", "x", "z"]);
  expect(rows("day").map(([day]) => day)).toEqual(["2026-12-01", "2026-12-02"]);

  const unpriced = records.map((record) => ({ ...record, cost: null }));
  const { columns } = usageTable(unpriced, "model", { texts: en, chats, experts, projects });
  expect(columns.map(({ header }) => header)).toEqual(["Model", "Tokens", "Tokens (you)", "Tokens (automatic)"]);
});
