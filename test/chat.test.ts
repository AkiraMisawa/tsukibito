import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Agent } from "../server/agent.ts";
import { createApp } from "../server/app.ts";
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

async function start() {
  const models = [{ id: "gpt-5", deployment: "first" }, { id: "gpt-4.1", deployment: "second" }];
  const config = parseConfig(JSON.stringify({ azure: { baseUrl: azure.url, models } }));
  agent = await Agent.start(config, home);
  app = createApp(agent, "dist");
}

beforeEach(async () => {
  vi.stubEnv("AZURE_OPENAI_API_KEY", "test-key");
  home = mkdtempSync(join(tmpdir(), "tsukibito-"));
  azure = await startFakeAzure({ words: ["承知", "しました"], delayMs: 20 });
  await start();
});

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

test("返答を途中で止められる", async () => {
  azure.close();
  await agent.stop();
  azure = await startFakeAzure({ words: Array(200).fill("あ"), delayMs: 50 });
  await start();

  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "長い話", model: FIRST });
  await watchUntil(id, (s) => (s.messages.at(-1)?.text.length ?? 0) > 3);
  await post(`/api/chats/${id}/stop`, {});

  const stopped = await watchUntil(id, (s) => !s.running);
  expect(stopped.error).toBeNull();
  expect(stopped.messages.at(-1)!.text.length).toBeLessThan(200);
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
