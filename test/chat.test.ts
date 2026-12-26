import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Agent } from "../server/agent.ts";
import { createApp } from "../server/app.ts";
import { Chat } from "../server/chat.ts";
import { parseConfig } from "../server/config.ts";
import { applyChatEvent, emptyChat, type ChatState } from "../shared/chat.ts";
import { startFakeAzure, type FakeAzure } from "./fake-azure.ts";

// 本物のCopilot SDKを動かし、モデルだけを偽のAzure OpenAIに差し替えて確かめる。

const ORIGIN = "http://localhost:4321";
const FIRST = "azure/gpt-5";
const SECOND = "azure/gpt-4.1";

let home: string;
let azure: FakeAzure;
let agent: Agent;
let app: Hono;

async function start(more: object = {}) {
  const models = [{ id: "gpt-5", deployment: "first" }, { id: "gpt-4.1", deployment: "second" }];
  const config = parseConfig(JSON.stringify({ azure: { baseUrl: azure.url, models }, ...more }));
  agent = await Agent.start(config, home);
  app = createApp(agent, "dist");
}

beforeEach(async () => {
  vi.stubEnv("AZURE_OPENAI_API_KEY", "test-key");
  home = mkdtempSync(join(tmpdir(), "tsukibito-"));
  azure = await startFakeAzure({ words: ["承知", "しました"], delayMs: 20 });
  await start();
});

const openPage = (url: string) => ({ name: "web_fetch", args: { url } });

/** 偽のAzure OpenAIを作り直して、起動し直す。 */
async function restartWith(options: Parameters<typeof startFakeAzure>[0], more?: object) {
  await agent.stop();
  azure.close();
  azure = await startFakeAzure(options);
  await start(more);
}

afterEach(async () => {
  await agent.stop();
  azure.close();
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return app.request(ORIGIN + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function createChat(model = FIRST): Promise<string> {
  return (await (await post("/api/chats", { model })).json()).id;
}

/** 画面と同じ方法で会話を受け取り、条件を満たした時点の状態を返す。 */
async function watchUntil(id: string, done: (state: ChatState) => boolean): Promise<ChatState> {
  const response = await app.request(`${ORIGIN}/api/chats/${id}/events`);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let state = emptyChat;
  let buffer = "";
  for (;;) {
    const { value, done: closed } = await reader.read();
    if (closed) throw new Error("条件を満たす前に終わりました");
    buffer += value;
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop()!;
    for (const block of blocks) {
      if (!block.startsWith("data: ")) continue;
      state = applyChatEvent(state, JSON.parse(block.slice("data: ".length)));
      if (done(state)) {
        await reader.cancel();
        return state;
      }
    }
  }
}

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
    expect(approvals).toMatchObject([{ kind: "page", site }]);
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
  expect(asking.approvals).toMatchObject([{ kind: "tool", server: "shop", tool: "stock" }]);
  expect(Object.keys(asking.brokenServers)).toEqual(["broken"]);
  await post(`/api/chats/${id}/approvals/${asking.approvals[0]!.id}`, { decision: "session" });

  // 2回目は同じツールなので、尋ねられずに進む。
  await watchUntil(id, (s) => !s.running);
  expect(JSON.stringify(azure.requests[2]!.body.input)).toMatch(/りんごは3個 \(本店\).*みかんは3個/);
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
