import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { afterEach, beforeEach, vi } from "vitest";
import { Agent } from "../server/agent.ts";
import { createApp } from "../server/app.ts";
import { parseConfig } from "../server/config.ts";
import { applyChatEvent, emptyChat, type ChatState } from "../shared/chat.ts";
import { startFakeAzure, type FakeAzure } from "./fake-azure.ts";

// 本物のCopilot SDKを動かし、モデルだけを偽のAzure OpenAIに差し替えて確かめるための準備。
// 読み込むと、テストごとに新しいサーバーが起動する。

export const ORIGIN = "http://localhost:4321";
export const FIRST = "azure/gpt-5";
export const SECOND = "azure/gpt-4.1";

export let home: string;
export let azure: FakeAzure;
export let agent: Agent;
export let app: Hono;

export async function start(more: object = {}) {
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

/** 偽のAzure OpenAIを作り直して、起動し直す。 */
export async function restartWith(options: Parameters<typeof startFakeAzure>[0], more?: object) {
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

export function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return app.request(ORIGIN + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

export async function createChat(options: object = {}): Promise<string> {
  return (await (await post("/api/chats", { model: FIRST, ...options })).json()).id;
}

/** 画面と同じ方法で会話を受け取り、条件を満たした時点の状態を返す。 */
export async function watchUntil(id: string, done: (state: ChatState) => boolean): Promise<ChatState> {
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
