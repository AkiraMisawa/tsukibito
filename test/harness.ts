import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { afterEach, beforeEach, inject, vi } from "vitest";
import { createApp } from "../server/app.ts";
import { configPath } from "../server/config.ts";
import { Host } from "../server/host.ts";
import { applyChatEvent, emptyChat, type ChatState } from "../shared/chat.ts";
import { startFakeAzure, type FakeAzure } from "./fake-azure.ts";

// Runs the real Copilot SDK against a fake Azure OpenAI.
// Importing this file starts a new server for every test.

export const ORIGIN = "http://localhost:4321";
export const FIRST = "azure/gpt-5";
export const SECOND = "azure/gpt-4.1";

export let home: string;
export let azure: FakeAzure;
export let host: Host;
export let app: Hono;
/** Called when the app has been stopped from outside */
export const stopped = vi.fn();

export async function start(more: object = {}) {
  const models = [{ id: "gpt-5", deployment: "first" }, { id: "gpt-4.1", deployment: "second" }];
  const config = { azure: { baseUrl: azure.url, models }, ...more };
  writeFileSync(configPath(home), JSON.stringify(config));
  host = await Host.start(home);
  app = createApp(host, inject("webRoot"), stopped);
}

beforeEach(async () => {
  vi.stubEnv("AZURE_OPENAI_API_KEY", "test-key");
  // The only sign-in from outside that the app accepts
  vi.stubEnv("COPILOT_GITHUB_TOKEN", undefined);
  home = mkdtempSync(join(tmpdir(), "tsukibito-"));
  azure = await startFakeAzure({ words: ["Cer", "tainly"], delayMs: 20 });
  await start();
});

/** Starts again with a new fake Azure OpenAI. */
export async function restartWith(options: Parameters<typeof startFakeAzure>[0], more?: object) {
  await host.stop();
  azure.close();
  azure = await startFakeAzure(options);
  await start(more);
}

afterEach(async () => {
  await host.stop();
  azure.close();
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

export async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  probe.close();
  return port;
}

export async function get<T>(path: string): Promise<T> {
  return (await app.request(ORIGIN + path)).json() as Promise<T>;
}

function send(method: string, path: string, body: unknown, headers: Record<string, string> = {}) {
  return app.request(ORIGIN + path, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

export function post(path: string, body: unknown, headers?: Record<string, string>) {
  return send("POST", path, body, headers);
}

export function put(path: string, body: unknown) {
  return send("PUT", path, body);
}

export async function createChat(options: object = {}): Promise<string> {
  return (await (await post("/api/chats", { model: FIRST, ...options })).json()).id;
}

/** Follows a conversation as the UI does and returns the first state that meets the condition. */
export async function watchUntil(id: string, done: (state: ChatState) => boolean): Promise<ChatState> {
  const response = await app.request(`${ORIGIN}/api/chats/${id}/events`);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let state = emptyChat;
  let buffer = "";
  for (;;) {
    const { value, done: closed } = await reader.read();
    if (closed) throw new Error("The stream ended before the condition was met");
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
