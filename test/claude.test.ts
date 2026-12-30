import { spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, globSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { modelOptions } from "../server/claude/engine.ts";
import { claudeEnv, configPath, parseConfig } from "../server/config.ts";
import type { Models } from "../shared/chat.ts";
import { describeConversation } from "./conversation.ts";
import { startFakeAzure } from "./fake-azure.ts";
import { addExpert } from "./folders.ts";
import {
  app,
  azure,
  changeSetting,
  createChat,
  FIRST,
  get,
  home,
  host,
  ORIGIN,
  post,
  restartWith,
  SECOND,
  start,
  watchUntil,
} from "./harness.ts";

// What only the engine for Claude does. vite.config.ts lists the tests that run with every engine.

async function talk(id: string, text: string) {
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  return watchUntil(id, (s) => !s.running);
}

const lastBody = () => JSON.stringify(azure.requests.at(-1)!.body);

test("lists the models of Claude, first the one that it recommends", { tags: ["CONF-1"] }, async () => {
  const { options, problems } = await get<Models>("/api/models");
  expect(problems).toEqual([]);
  expect(options.map(({ provider }) => provider)).toEqual(options.map(() => "claude"));
  expect(options.map(({ id }) => id)).toEqual(expect.arrayContaining([FIRST, SECOND]));

  const model = (value: string, resolvedModel: string) => {
    return { value, resolvedModel, displayName: value.toUpperCase(), description: "" };
  };
  const models = [model("default", "b-1"), model("a", "a-1"), model("b", "b-1")];
  expect(modelOptions(models)).toMatchObject([{ id: "claude/b", name: "B" }, { id: "claude/a" }]);
});

test("offers Claude only if it is switched on, and says what is missing", { tags: ["CLAUDE-1", "CLAUDE-2"] }, async () => {
  const modelsWith = async (config: object) => {
    await host.stop();
    await start(config);
    return get<Models>("/api/models");
  };
  expect(await modelsWith({ claude: undefined })).toEqual({ options: [], problems: [] });
  expect(await modelsWith({ claude: { enabled: true } })).toEqual({
    options: [],
    problems: [{ code: "claude-needs-sign-in" }],
  });
  expect(await modelsWith({ claude: { enabled: true, apiKeyEnv: "NO_SUCH_KEY" } })).toEqual({
    options: [],
    problems: [{ code: "claude-key-missing", detail: "NO_SUCH_KEY" }],
  });
});

test("a test that runs out of time can show what Claude Code did last", { tags: ["repo"] }, async () => {
  await talk(await createChat(), "Hello");
  expect(describeConversation()).toContain("[API REQUEST]");
});

test("says that a build comes without Claude", { tags: ["CLAUDE-2"] }, async () => {
  const sdk = "@anthropic-ai/claude-agent-sdk";
  vi.doMock(sdk, () => {
    throw new Error("Not there");
  });
  onTestFinished(() => void vi.doUnmock(sdk));
  const { problems } = await get<Models>("/api/models");
  expect(problems).toEqual([{ code: "claude-not-included" }]);
});

test("the switch in the settings keeps the rest of what is set for Claude", { tags: ["CLAUDE-1", "CONF-7"] }, async () => {
  const switchTo = async (claude: boolean) => {
    expect((await changeSetting("claude.enabled", claude)).status).toBe(200);
    const { claude: saved } = JSON.parse(readFileSync(configPath(home), "utf8"));
    expect(saved).toEqual({ enabled: claude, baseUrl: azure.url, apiKeyEnv: "TEST_CLAUDE_KEY" });
    return (await get<Models>("/api/models")).options.length;
  };
  expect(await switchTo(false)).toBe(0);
  expect(await switchTo(true)).toBeGreaterThan(0);
});

test("ignores keys that are there for other uses of Claude", { tags: ["CLAUDE-3"] }, () => {
  const env = {
    ANTHROPIC_API_KEY: "a",
    ANTHROPIC_AUTH_TOKEN: "b",
    CLAUDE_CODE_OAUTH_TOKEN: "c",
    CLAUDE_CODE_USE_BEDROCK: "1",
    MY_KEY: "d",
  };
  const used = (claude: object) => claudeEnv(parseConfig(JSON.stringify({ claude })), "home", env);
  const own = {
    MY_KEY: "d",
    CLAUDE_CONFIG_DIR: join("home", "claude", "sdk"),
    CLAUDE_CODE_TMPDIR: join("home", "claude", "tmp"),
  };
  expect(used({})).toEqual(own);
  expect(used({ apiKeyEnv: "MY_KEY" })).toEqual({ ...own, ANTHROPIC_API_KEY: "d" });
});

test("Claude Code reaches the app past the proxy of the computer", { tags: ["CONF-24"] }, async () => {
  for (const name of ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"]) {
    vi.stubEnv(name, "http://127.0.0.1:1");
  }
  for (const name of ["NO_PROXY", "no_proxy"]) vi.stubEnv(name, undefined);
  await restartWith({ words: ["Certainly"] });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Hi", model: FIRST });
  const { messages } = await watchUntil(id, (state) => !state.running);
  expect(messages.at(-1)).toMatchObject({ role: "assistant", text: "Certainly" });
});

test("a conversation cannot change between Claude and other models", { tags: ["CLAUDE-4"] }, async () => {
  const id = await createChat();
  await talk(id, "Hello");
  const response = await post(`/api/chats/${id}/messages`, { text: "Go on", model: "auto" });
  expect(await response.json()).toEqual({ error: { code: "engine-fixed" } });
  expect(await watchUntil(id, () => true)).toMatchObject({ running: false, model: FIRST });
});

test("an expert for Claude can be asked with another model", { tags: ["CLAUDE-4"] }, async () => {
  addExpert("stock", "Stock", `model: ${SECOND}\n`);
  const other = await startFakeAzure({ words: ["No"] });
  onTestFinished(() => other.close());
  await restartWith({ words: ["Yes"] }, { azure: { baseUrl: other.url, models: [{ id: "gpt-5" }] } });
  const id = await createChat({ model: "azure/gpt-5", expert: "stock" });
  const response = await post(`/api/chats/${id}/messages`, { text: "Hello", model: "azure/gpt-5" });
  expect(response.ok).toBe(true);
  const { messages } = await watchUntil(id, (s) => !s.running);
  expect(messages.at(-1)!.text).toBe("No");
});

test("reads the long results of its own conversation, but not of others", { tags: ["TOKEN-4", "SAFE-5"] }, async () => {
  const mcpServers = {
    shop: {
      command: process.execPath,
      args: [join(import.meta.dirname, "fake-mcp.mjs")],
      env: { SHOP: "Main Street", REPEAT: "5000" },
    },
  };
  const calls = [{ name: "shop-stock", args: { item: "apples" } }];
  await restartWith({ words: ["Yes"], calls }, { mcpServers });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Apples?", model: FIRST });
  const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "once" });
  await watchUntil(id, (s) => !s.running);

  const [path] = globSync("claude/sdk/projects/*/*/tool-results/*", { cwd: home });
  const read = { name: "grep", args: { path: join(home, path!), pattern: "Main", output_mode: "count" } };
  const [transcript] = globSync("claude/sdk/projects/*/*.jsonl", { cwd: home });
  const readTranscript = { name: "view", args: { path: join(home, transcript!) } };
  await restartWith({ words: ["Yes"], calls: [read, readTranscript] }, { mcpServers });
  await talk(id, "And now?");
  const results = () =>
    (azure.requests.at(-1)!.body.input as { type?: string; output?: string }[])
      .filter(({ type }) => type === "function_call_output")
      .map(({ output }) => output);
  expect(results().slice(-2)).toEqual([
    expect.stringContaining("Found"),
    expect.stringContaining("can't be read"),
  ]);
  await restartWith({ words: ["Yes"], calls: [read] }, { mcpServers });
  await talk(await createChat(), "And in another conversation?");
  expect(results()).toEqual([expect.stringContaining("can't be read")]);
});

test("leaves nothing of a deleted conversation on the disk", { tags: ["CHAT-9"] }, async () => {
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, {
    text: "Remember the xylophone",
    model: FIRST,
    files: [{ name: "a.png", data: png }],
  });
  await watchUntil(id, (s) => !s.running);
  const files = () =>
    globSync("**/*", { cwd: home })
      .map((path) => join(home, path))
      .filter((path) => statSync(path).isFile());
  const about = () =>
    files().filter((path) => path.endsWith(".png") || readFileSync(path, "utf8").includes("xylophone"));
  expect(about()).not.toEqual([]);

  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE" });
  expect(about().map((path) => basename(path))).toEqual([]);
});

test("a conversation can be deleted while Claude Code removes folders", { tags: ["CHAT-9"] }, async () => {
  const ids = await Promise.all(Array.from({ length: 10 }, () => createChat()));
  // Claude Code does that for other conversations, at any time.
  const folder = join(home, "claude", "tmp", "probes");
  const program = `
    const fs = require("node:fs");
    for (let first = 0; ; first += 50) {
      const folders = Array.from({ length: 50 }, (_, index) => ${JSON.stringify(folder)} + "/" + (first + index));
      for (const each of folders) fs.mkdirSync(each, { recursive: true });
      for (const each of folders) fs.rmdirSync(each);
    }`;
  const busy = spawn(process.execPath, ["-e", program], { stdio: "inherit" });
  const ended = once(busy, "exit");
  try {
    await expect.poll(() => existsSync(folder)).toBe(true);
    for (const id of ids) {
      expect((await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE" })).status).toBe(204);
    }
  } finally {
    // Before the folder of the test is removed
    busy.kill();
    await ended;
  }
});

test("goes on after the folder of the experts has moved", { tags: ["CHAT-4"] }, async () => {
  addExpert("stock", "Stock");
  const id = await createChat({ expert: "stock" });
  await talk(id, "First");
  cpSync(join(home, "experts"), join(home, "moved"), { recursive: true });
  await restartWith({ words: ["Yes"] }, { expertsDirectory: join(home, "moved") });
  await talk(id, "Second");
  expect(lastBody()).toContain("First");
});
