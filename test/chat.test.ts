import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { Chat } from "../server/chat.ts";
import type { ChatState } from "../shared/chat.ts";
import {
  agent,
  app,
  azure,
  createChat,
  FIRST,
  home,
  ORIGIN,
  post,
  restartWith,
  SECOND,
  start,
  watchUntil,
} from "./harness.ts";

const openPage = (url: string) => ({ name: "web_fetch", args: { url } });
const texts = (state: ChatState) => state.messages.map(({ role, text }) => [role, text]);

test("送ったメッセージへの返答が、途中の文も含めて届く", async () => {
  const id = await createChat();
  const partial = watchUntil(id, (s) => s.messages.at(-1)?.text === "承知");
  const finished = watchUntil(id, (s) => !s.running && s.messages.length === 2);

  expect((await post(`/api/chats/${id}/messages`, { text: "お願い", model: FIRST })).status).toBe(202);

  expect((await partial).running).toBe(true);
  expect(texts(await finished)).toEqual([
    ["user", "お願い"],
    ["assistant", "承知しました"],
  ]);
  expect(azure.requests).toMatchObject([
    { path: "/openai/v1/responses", apiKey: "test-key", body: { model: "first" } },
  ]);
});

test("途中でモデルを替えても会話が続き、起動し直しても残る", async () => {
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "1つ目", model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.length === 2);
  await post(`/api/chats/${id}/messages`, { text: "2つ目", model: SECOND });
  await watchUntil(id, (s) => !s.running && s.messages.length === 4);

  await agent.stop();
  await start();

  const restored = await watchUntil(id, () => true);
  expect(restored.model).toBe(SECOND);
  expect(texts(restored)).toEqual([
    ["user", "1つ目"],
    ["assistant", "承知しました"],
    ["user", "2つ目"],
    ["assistant", "承知しました"],
  ]);
  expect(azure.requests.map(({ body }) => body.model)).toEqual(["first", "second"]);
});

test("履歴を本文で検索でき、消した会話は残らない", async () => {
  const fx = await createChat();
  await post(`/api/chats/${fx}/messages`, { text: "ＧＢＰの相場を調べて", model: FIRST });
  await watchUntil(fx, (s) => !s.running);
  const travel = await createChat();
  await post(`/api/chats/${travel}/messages`, { text: "旅行の計画", model: FIRST });
  await watchUntil(travel, (s) => !s.running);
  await createChat(); // 何も送っていない会話は一覧に出ない

  const ids = async (query: string) => {
    const response = await app.request(`${ORIGIN}/api/chats?q=${encodeURIComponent(query)}`);
    return (await response.json()).map(({ id }: { id: string }) => id);
  };
  expect(await ids("")).toEqual([travel, fx]);
  expect(await ids("gbp 承知")).toEqual([fx]);
  expect(await ids("ない言葉")).toEqual([]);

  await app.request(`${ORIGIN}/api/chats/${fx}`, { method: "DELETE" });
  expect(await ids("")).toEqual([travel]);
  expect((await app.request(`${ORIGIN}/api/chats/${fx}/events`)).status).toBe(404);
});

test("添付した画像と文章が、モデルに読める形で届く", async () => {
  const id = await createChat();
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  // 「品名」をShift_JISで書いたもの。Excelが書き出すCSVを想定している。
  const csv = Buffer.from([0x95, 0x69, 0x96, 0xbc]).toString("base64");
  const files = [
    { name: "画面.png", data: png },
    { name: "在庫.csv", data: csv },
  ];
  await post(`/api/chats/${id}/messages`, { text: "", model: FIRST, files });

  const finished = await watchUntil(id, (s) => !s.running);
  expect(finished.messages[0]!.files).toEqual(["画面.png", "在庫.csv"]);
  const input = JSON.stringify(azure.requests[0]!.body.input);
  expect(input).toContain(`data:image/png;base64,${png}`);
  expect(input).toContain("品名");
});

test("読めない形式の添付は、理由を示して断る", async () => {
  const id = await createChat();
  const files = [{ name: "a.zip", data: Buffer.from("PK\x03\x04\0\0").toString("base64") }];
  const response = await post(`/api/chats/${id}/messages`, { text: "見て", model: FIRST, files });
  expect(response.status).toBe(400);
  expect((await response.json()).error).toContain("a.zip");
});

test("返答を途中で止められる", async () => {
  await restartWith({ words: Array(200).fill("あ"), delayMs: 50 });

  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "長い話", model: FIRST });
  await watchUntil(id, (s) => (s.messages.at(-1)?.text.length ?? 0) > 3);
  await post(`/api/chats/${id}/stop`, {});

  const stopped = await watchUntil(id, (s) => !s.running);
  expect(stopped.error).toBeNull();
  expect(stopped.messages.at(-1)!.text.length).toBeLessThan(200);
});

test("ページを開く前に尋ね、許可したサイトは同じ会話でもう尋ねない", async () => {
  // .invalidは存在しないことが決まっているので、許可しても外部にはつながらない。
  const opens = ["https://a.invalid/1", "https://b.invalid/2", "https://b.invalid/3"];
  await restartWith({ words: ["はい"], calls: opens.map(openPage) });

  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "ポンドはいくら?", model: FIRST });
  const decide = async (site: string, decision: string) => {
    const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
    expect(approvals).toMatchObject([{ scope: site }]);
    await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision });
  };
  await decide("a.invalid", "deny");
  await decide("b.invalid", "session");
  await watchUntil(id, (s) => !s.running);

  const [, denied, ...fetched] = azure.requests.map(({ body }) => JSON.stringify(body.input.at(-1)));
  expect(denied).toContain("断りました");
  expect(fetched).toHaveLength(2);
  for (const result of fetched) expect(result).toContain("Failed to fetch https://b.invalid/");
});

test("確認を待っている間でも止められる", async () => {
  await restartWith({ words: ["はい"], calls: [openPage("https://a.invalid/")] });

  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "ポンドはいくら?", model: FIRST });
  await watchUntil(id, (s) => s.approvals.length > 0);
  await post(`/api/chats/${id}/stop`, {});

  expect((await watchUntil(id, (s) => !s.running)).approvals).toEqual([]);
});

test("MCPサーバーのツールを、許可を得てから使う", async () => {
  vi.stubEnv("SHOP_NAME", "本店");
  const mcpServers = {
    shop: {
      command: process.execPath,
      args: [join(import.meta.dirname, "fake-mcp.mjs")],
      env: { SHOP: "${env:SHOP_NAME}" },
    },
    broken: { command: "tsukibito-no-such-command" },
  };
  const calls = ["りんご", "みかん"].map((item) => ({ name: "shop-stock", args: { item } }));
  await restartWith({ words: ["はい"], calls }, { mcpServers });

  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "りんごはある?", model: FIRST });
  const asking = await watchUntil(id, (s) => s.approvals.length > 0);
  expect(asking.approvals).toMatchObject([{ scope: "shop の stock" }]);
  expect(Object.keys(asking.brokenServers)).toEqual(["broken"]);
  await post(`/api/chats/${id}/approvals/${asking.approvals[0]!.id}`, { decision: "session" });

  // 2回目は同じツールなので、尋ねられずに進む。
  await watchUntil(id, (s) => !s.running);
  expect(JSON.stringify(azure.requests[2]!.body.input)).toMatch(/りんごは3個 \(本店\).*みかんは3個/);
});

test("使わないMCPのツールは、説明を送らずに必要なときだけ読み込む", async () => {
  const mcpServers = {
    shop: {
      command: process.execPath,
      args: [join(import.meta.dirname, "fake-mcp.mjs")],
      env: { OTHERS: "40" },
    },
  };
  const calls = [
    { name: "tool_search_tool", args: { pattern: "stock", query: "stock" } },
    { name: "shop-stock", args: { item: "りんご" } },
  ];
  await restartWith({ words: ["はい"], calls }, { mcpServers });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "りんごはある?", model: FIRST });
  const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "once" });
  await watchUntil(id, (s) => !s.running);

  const names = (index: number) =>
    (azure.requests[index]!.body as unknown as { tools: { name: string }[] }).tools.map(({ name }) => name);
  expect(names(0)).not.toContain("shop-stock");
  expect(names(1)).toContain("shop-stock");
  expect(names(1)).not.toContain("shop-other1");
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("りんごは3個");
});

test("MCPのツールの長い結果は、全部を送らずに必要な所だけ読める", async () => {
  const mcpServers = {
    shop: {
      command: process.execPath,
      args: [join(import.meta.dirname, "fake-mcp.mjs")],
      env: { SHOP: "本店", REPEAT: "5000" },
    },
  };
  const calls = [{ name: "shop-stock", args: { item: "りんご" } }];
  await restartWith({ words: ["はい"], calls }, { mcpServers });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "りんごはある?", model: FIRST });
  const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "once" });
  await watchUntil(id, (s) => !s.running);

  const last = JSON.stringify(azure.requests.at(-1)!.body);
  expect(last.length).toBeLessThan(20_000);
  const [result] = readdirSync(join(home, "results"));
  expect(last).toContain(result);
  expect(readFileSync(join(home, "results", result!), "utf8")).toContain("りんごは3個 (本店)");
});

test("やり取りした量を数え、開き直しても合計が残る", async () => {
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "1つ目", model: FIRST });
  const usage = { input: 100, cached: 80, output: 5, credits: 0 };
  expect((await watchUntil(id, (s) => !s.running)).usage).toEqual(usage);

  await restartWith({ words: ["はい"] });
  await post(`/api/chats/${id}/messages`, { text: "2つ目", model: FIRST });
  const { usage: total } = await watchUntil(id, (s) => !s.running && s.messages.length === 4);
  expect(total).toEqual({ input: 200, cached: 160, output: 10, credits: 0 });
});

test("使っていない会話は閉じられ、開けば続きから話せる", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  try {
    await restartWith({ words: ["はい"] });
    const id = await createChat();
    await post(`/api/chats/${id}/messages`, { text: "1つ目", model: FIRST });
    await watchUntil(id, (s) => !s.running);
    const closed = vi.spyOn(Chat.prototype, "close");
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());

    await post(`/api/chats/${id}/messages`, { text: "2つ目", model: FIRST });
    expect((await watchUntil(id, (s) => !s.running)).messages).toHaveLength(4);
  } finally {
    vi.useRealTimers();
  }
});

test("Azureのモデルが選択肢の先頭に並ぶ", async () => {
  const { options } = await (await app.request(`${ORIGIN}/api/models`)).json();
  expect(options.slice(0, 2)).toEqual([
    { id: FIRST, name: "gpt-5", provider: "azure" },
    { id: SECOND, name: "gpt-4.1", provider: "azure" },
  ]);
});

test("ほかのWebサイトからの操作は断る", async () => {
  const fromOtherSite = await post("/api/chats", { model: FIRST }, { origin: "https://evil.example" });
  const rebound = await app.request("http://evil.example:4321/api/models");
  expect([fromOtherSite.status, rebound.status]).toEqual([403, 403]);
});

test("ない会話を開くと404を返す", async () => {
  expect((await app.request(`${ORIGIN}/api/chats/unknown/events`)).status).toBe(404);
});
