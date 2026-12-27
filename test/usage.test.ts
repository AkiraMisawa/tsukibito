import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { withCost } from "../server/usageLog.ts";
import { localDay } from "../shared/days.ts";
import { en } from "../shared/locales/en.ts";
import type { PricedUsage, UsageReport } from "../shared/usage.ts";
import { coveredByPlan, usageTable } from "../web/usageTable.ts";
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

test("counts Claude at the prices of the API, but as nothing if a plan covers it", { tags: ["CLAUDE-5"] }, () => {
  const tokens = { input: 100, cached: 80, output: 5, credits: 0 };
  const chat = { chatId: "a", expert: null, automatic: false, day: today };
  const record = { ...chat, ...tokens, model: "x", provider: "claude" as const, dollars: 0.5 };
  expect(withCost(record, {}).cost).toBe(0.5);
  const covered = withCost({ ...record, plan: true }, {});
  expect(covered).toMatchObject({ cost: 0, dollars: 0.5 });
  expect(coveredByPlan([withCost(record, {}), covered])).toBe(0.5);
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
