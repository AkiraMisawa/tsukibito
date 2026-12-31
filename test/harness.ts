import { once } from "node:events";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Hono } from "hono";
import { afterEach, beforeEach, inject, vi } from "vitest";
import { createApp } from "../server/app.ts";
import { configPath } from "../server/config.ts";
import { removeFolder } from "../server/files.ts";
import { Host } from "../server/host.ts";
import type { OpenView } from "../server/webPage.ts";
import { applyChatEvent, emptyChat, type ChatState } from "../shared/chat.ts";
import { condition } from "./conditions.ts";
import { describeConversation, forgetConversation } from "./conversation.ts";
import { startFakeAzure, type FakeModel, type FakeOptions } from "./fake-azure.ts";
import { startFakeClaude } from "./fake-claude.ts";

// Runs the real Copilot SDK against a fake Azure OpenAI, or the real Claude Agent SDK against a
// fake Claude. vite.config.ts runs the tests with both.
// Importing this file starts a new server for every test.

/** Whether the tests run with Claude this time */
export const WITH_CLAUDE = process.env.TEST_ENGINE === "claude";
export const ORIGIN = "http://localhost:4321";
export const FIRST = WITH_CLAUDE ? "claude/opus" : "azure/gpt-5";
export const SECOND = WITH_CLAUDE ? "claude/sonnet" : "azure/gpt-4.1";
/** What the SDK calls its tool for commands */
export const SHELL_TOOL = process.platform === "win32" && !WITH_CLAUDE ? "powershell" : "bash";
/** What the requests to the model call the first and the second one */
export const [FIRST_NAME, SECOND_NAME] = WITH_CLAUDE
  ? ["claude-opus-5-6", "claude-sonnet-5-6"]
  : ["first", "second"];

export let home: string;
/** The fake model, which is a fake Claude when the tests run with Claude */
export let azure: FakeModel;
export let host: Host;
export let app: Hono;
/** What the desktop app has in addition. Only some tests set it, before they start the app again */
export const desktop: { openView?: OpenView } = {};

export async function start(more: object = {}) {
  const models = [{ id: "gpt-5", deployment: "first" }, { id: "gpt-4.1", deployment: "second" }];
  const supplier = WITH_CLAUDE
    ? { claude: { enabled: true, baseUrl: azure.url, apiKeyEnv: "TEST_CLAUDE_KEY" } }
    : { azure: { baseUrl: azure.url, models } };
  // Only some tests are about the judge. The others answer every question themselves.
  const config = { ...supplier, permissions: { mode: "allowlist" }, ...more };
  writeFileSync(configPath(home), JSON.stringify(config));
  host = await Host.start(home, desktop.openView);
  app = createApp(host, inject("webRoot"));
}

const startFake = (options: FakeOptions) =>
  (WITH_CLAUDE ? startFakeClaude : startFakeAzure)(condition.quickModel ? { ...options, delayMs: 0 } : options);

beforeEach(async () => {
  forgetConversation();
  desktop.openView = undefined;
  vi.stubEnv("AZURE_OPENAI_API_KEY", "test-key");
  vi.stubEnv("TEST_CLAUDE_KEY", "test-key");
  // The only sign-in from outside that the app accepts
  vi.stubEnv("COPILOT_GITHUB_TOKEN", undefined);
  home = mkdtempSync(join(tmpdir(), "tsukibito-"));
  azure = await startFake({ words: ["Cer", "tainly"], delayMs: 20 });
  await start();
});

/** Starts again with a new fake model. */
export async function restartWith(options: FakeOptions, more?: object) {
  await host.stop();
  azure.close();
  azure = await startFake(options);
  await start(more);
}

afterEach(async ({ task }) => {
  // The second is what `expect.poll` says, as the cause of the difference that it shows.
  const said = task.result?.errors?.flatMap(({ message, cause }) => [message, cause?.message ?? ""]) ?? [];
  const ranOut = /timed out|did not succeed in time|Timeout \d+ms exceeded/;
  if (said.some((each) => ranOut.test(each))) console.error(describeConversation());
  await host.stop();
  azure.close();
  vi.unstubAllEnvs();
  await removeFolder(home);
});

/** Below the ports that systems give out by themselves, so that nothing takes it before the app does */
let lastPort = 20_000 + 100 * Number(process.env.VITEST_POOL_ID);

/** Finds a port for an app that has to know its port in advance. */
export async function freePort(): Promise<number> {
  const probe = createServer().listen(++lastPort, "127.0.0.1");
  const isFree = await once(probe, "listening").then(() => true, () => false);
  probe.close();
  return isFree ? lastPort : freePort();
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

export function patch(path: string, body: unknown) {
  return send("PATCH", path, body);
}

/** Changes one setting, such as "azure.baseUrl". Without a value, it gets its default again. */
export function changeSetting(key: string | string[], value?: unknown) {
  const path = typeof key === "string" ? key.split(".") : key;
  return patch("/api/settings", { path, value });
}

/** Waits until neither tsukibito nor an expert is at work. */
export async function settle(): Promise<void> {
  while ((await host.agent).busy) await sleep(20);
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

/** What the tools returned to the model in the latest conversation */
export function toolResults(): string[] {
  const input = azure.requests.at(-1)!.body.input as { type?: string; output?: string }[];
  return input.filter(({ type }) => type === "function_call_output").map(({ output }) => output!);
}
