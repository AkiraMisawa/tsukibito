import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { localDay, withCost } from "../server/usageLog.ts";
import { en } from "../shared/locales/en.ts";
import type { PricedUsage, UsageReport } from "../shared/usage.ts";
import { usageTable } from "../web/usageTable.ts";
import { app, createChat, FIRST, get, home, ORIGIN, post, restartWith, SECOND, watchUntil } from "./harness.ts";

const today = localDay(new Date());
const MONTH = today.slice(0, "yyyy-mm".length);
const report = () => get<UsageReport>(`/api/usage?month=${MONTH}`);

async function ask(id: string, model = FIRST) {
  const { messages } = await watchUntil(id, () => true);
  await post(`/api/chats/${id}/messages`, { text: "Please", model });
  await watchUntil(id, (s) => !s.running && s.messages.length >= messages.length + 2);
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

  const common = { day: today, provider: "azure", automatic: false, credits: 0, cost: null };
  const once = { input: 100, cached: 80, output: 5 };
  const twice = { input: 200, cached: 160, output: 10 };
  const { months, records } = await report();
  expect(months).toEqual([MONTH]);
  expect(records).toHaveLength(3);
  const request = expect.not.stringMatching(id);
  for (const record of [
    { chatId: id, expert: null, model: "gpt-5", ...twice },
    { chatId: id, expert: null, model: "gpt-4.1", ...once },
    { chatId: request, expert: "stock", model: "gpt-5", ...once },
  ]) {
    expect(records).toContainEqual({ ...common, ...record });
  }

  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE" });
  expect((await report()).records).toEqual(records);
});

test("knows the cost where a price is set", { tags: ["USAGE-3"] }, async () => {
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

test("refuses a month that is not one", async () => {
  expect((await app.request(`${ORIGIN}/api/usage?month=../config`)).status).toBe(400);
});

test("adds up by expert, conversation, model or day", { tags: ["USAGE-1"] }, () => {
  const base = { cached: 0, credits: 0, provider: "copilot", output: 0 } as const;
  const records: PricedUsage[] = [
    { ...base, day: "2026-12-02", chatId: "a", expert: null, model: "x", automatic: false, input: 10, cost: 1 },
    { ...base, day: "2026-12-02", chatId: "b", expert: "dev", model: "x", automatic: false, input: 20, cost: 2 },
    { ...base, day: "2026-12-01", chatId: "c", expert: "dev", model: "y", automatic: true, input: 40, cost: 4 },
    { ...base, day: "2026-12-01", chatId: "c", expert: "dev", model: "z", automatic: true, input: 80, cost: null },
  ];
  const experts = [{ id: "dev", name: "Development", description: "", model: null, effort: null, problem: null }];
  const chats = [{ id: "b", title: "Fix it", updatedAt: "" }];
  const rows = (by: Parameters<typeof usageTable>[1]) =>
    usageTable(records, by, { texts: en, chats, experts }).rows.map(({ texts, numbers }) => [
      ...texts.slice(0, -6),
      ...numbers.slice(-6),
    ]);

  // The cost and then the tokens: in total, of the user's requests, and of automatic work
  expect(rows("expert")).toEqual([
    ["Development", 6, 2, 4, 140, 20, 120],
    ["tsukibito", 1, 1, null, 10, 10, 0],
  ]);
  expect(rows("chat")).toEqual([
    ["Deleted conversation", "Development", 4, null, 4, 120, 0, 120],
    ["Fix it", "Development", 2, 2, null, 20, 20, 0],
    ["Deleted conversation", "tsukibito", 1, 1, null, 10, 10, 0],
  ]);
  expect(rows("model").map(([model]) => model)).toEqual(["y", "x", "z"]);
  expect(rows("day").map(([day]) => day)).toEqual(["2026-12-01", "2026-12-02"]);

  const unpriced = records.map((record) => ({ ...record, cost: null }));
  const { columns } = usageTable(unpriced, "model", { texts: en, chats, experts });
  expect(columns.map(({ header }) => header)).toEqual(["Model", "Tokens", "Tokens (you)", "Tokens (automatic)"]);
});
