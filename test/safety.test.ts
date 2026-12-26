import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { PermissionRequest } from "@github/copilot-sdk";
import { expect, test } from "vitest";
import { judge } from "../server/permissions.ts";
import { NOWHERE, signInAs, startFakeGitHub } from "./fake-github.ts";
import { addExpert, write } from "./folders.ts";
import {
  app,
  azure,
  createChat,
  FIRST,
  get,
  home,
  host,
  ORIGIN,
  post,
  restartWith,
  start,
  watchUntil,
} from "./harness.ts";

const SHARED_TOOLS = ["draw_graph", "find_requests", "read_request", "web_fetch"];
const KNOWLEDGE_TOOLS = ["find_knowledge", "read_knowledge"];
const MANAGER_TOOLS = [
  "ask_expert",
  "save_expert",
  "save_trigger",
  "tool_search_tool",
  ...KNOWLEDGE_TOOLS,
];
const EXPERT_TOOLS = ["create", "edit", "finish_request", "glob", "grep", "skill", "view"];

type Body = { tools: { name: string }[]; input: { content?: { text?: string }[] }[] };

type Decision = "once" | "session" | "deny";

/** Sends a message and answers every question the same way. Returns the questions. */
async function talk(id: string, decision: Decision, text = "Go ahead"): Promise<string[]> {
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  const asked: string[] = [];
  for (;;) {
    const { running, approvals } = await watchUntil(
      id,
      (s) => !s.running || s.approvals.some(({ id }) => !asked.includes(id)),
    );
    if (!running) return asked;
    for (const approval of approvals) {
      asked.push(approval.id);
      await post(`/api/chats/${id}/approvals/${approval.id}`, { decision });
    }
  }
}

const lastBody = () => JSON.stringify(azure.requests.at(-1)!.body);

/** The tools that the model can call, and those that it can look for */
function toolNames(): string[] {
  const { tools, input } = azure.requests.at(-1)!.body as unknown as Body;
  const texts = input.flatMap(({ content }) => (content ?? []).map(({ text }) => text ?? ""));
  const list = texts.find((text) => text.includes("deferred tools")) ?? "";
  const deferred = [...list.matchAll(/^- "(.+)"$/gm)].map(([, name]) => name!);
  return [...tools.map(({ name }) => name), ...deferred].sort();
}

test("the model is given only the tools it may use", { tags: ["SAFE-5"] }, async () => {
  addExpert("stock", "Stock");
  await talk(await createChat(), "deny");
  expect(toolNames()).toEqual([...MANAGER_TOOLS, ...SHARED_TOOLS].sort());
  await talk(await createChat({ expert: "stock" }), "deny");
  expect(toolNames()).toEqual([...EXPERT_TOOLS, ...SHARED_TOOLS].sort());
});

test("signing in to GitHub does not give the model more tools", { tags: ["CONF-16"] }, async () => {
  addExpert("stock", "Stock");
  await host.stop();
  const requests = await startFakeGitHub();
  signInAs("one");
  await start(NOWHERE);
  for (const [options, own] of [[{}, MANAGER_TOOLS], [{ expert: "stock" }, EXPERT_TOOLS]] as const) {
    await talk(await createChat(options), "deny");
    expect(toolNames()).toEqual([...own, ...SHARED_TOOLS].sort());
  }
  expect(await get("/api/accounts")).toMatchObject({ accounts: [{ login: "one", canUse: true }] });
  expect(requests.map(({ path }) => path)).not.toContain("/mcp/readonly");
});

test("a tool that was not given cannot be used anyway", { tags: ["SAFE-5"] }, async () => {
  const secret = write("secret.txt", "TOP SECRET");
  const target = join(home, "made-by-command");
  await restartWith({
    words: ["ok"],
    calls: [
      { name: "bash", args: { command: `touch ${target}` } },
      { name: "powershell", args: { command: `New-Item ${target}` } },
      { name: "view", args: { path: secret } },
    ],
  });
  expect(await talk(await createChat(), "once")).toEqual([]);
  expect(existsSync(target)).toBe(false);
  expect(azure.requests).toHaveLength(4);
  expect(lastBody()).not.toContain("TOP SECRET");
});

test("an expert cannot search outside its folders", { tags: ["SAFE-6"] }, async () => {
  addExpert("stock", "Stock");
  write("secret.txt", "TOP SECRET");
  const search = { pattern: "TOP", output_mode: "content" };
  await restartWith({
    words: ["ok"],
    calls: [
      { name: "grep", args: { ...search, path: home } },
      { name: "grep", args: { ...search, path: join("..", "..") } },
      { name: "glob", args: { pattern: "**/*.txt", path: home } },
      { name: "glob", args: { pattern: "../../*.txt" } },
      { name: "view", args: { path: home } },
      { name: "grep", args: { pattern: "Body of", output_mode: "content" } },
    ],
  });
  expect(await talk(await createChat({ expert: "stock" }), "once")).toEqual([]);
  expect(lastBody()).toContain("Body of the facts");
  expect(lastBody()).not.toContain("TOP SECRET");
  expect(lastBody()).not.toContain("secret.txt");
});

test(
  "what the user refuses does not happen",
  { tags: ["SAFE-2", "SAFE-4", "SAFE-7"] },
  async () => {
    const folder = addExpert("stock", "Stock");
    const log = join(home, "calls.log");
    const server = {
      command: process.execPath,
      args: [join(import.meta.dirname, "fake-mcp.mjs")],
      env: { CALL_LOG: log },
    };
    const facts = join(folder, "knowledge", "facts.md");
    const pears = join(folder, "knowledge", "pears.md");
    const calls = [
      { name: "shop-stock", args: { item: "pear" } },
      { name: "create", args: { path: pears, file_text: "x" } },
      { name: "edit", args: { path: facts, old_str: "Body", new_str: "x" } },
    ];
    await restartWith({ words: ["ok"], calls }, { mcpServers: { shop: server } });
    expect(await talk(await createChat({ expert: "stock" }), "deny")).toHaveLength(3);
    expect(existsSync(log)).toBe(false);
    expect(existsSync(pears)).toBe(false);
    expect(readFileSync(facts, "utf8")).toContain("Body");
    expect(lastBody().match(/The user rejected this tool call/g)).toHaveLength(3);
  },
);

test("an answer cannot be changed afterwards", { tags: ["SAFE-4"] }, async () => {
  const calls = [{ name: "web_fetch", args: { url: "https://a.invalid/" } }];
  await restartWith({ words: ["ok"], calls });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Go ahead", model: FIRST });
  const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
  const answer = (decision: Decision) =>
    post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision });
  expect((await answer("deny")).status).toBe(202);
  const late = await answer("once");
  expect(late.status).toBe(409);
  expect((await late.json()).error.code).toBe("approval-over");
});

test("what no rule allows is refused without a question", { tags: ["SAFE-1", "SAFE-5"] }, () => {
  const ask = (request: object) =>
    judge(request as PermissionRequest, { directory: null, folders: [] }).kind;
  expect(ask({ kind: "shell", fullCommandText: "ls" })).toBe("deny");
  expect(ask({ kind: "write", fileName: "a.md", diff: "" })).toBe("deny");
  expect(ask({ kind: "url", url: "not an address" })).toBe("deny");
  expect(ask({ kind: "url", url: "https://a.invalid/" })).toBe("ask");
});

test("permission covers one site and one conversation", { tags: ["SAFE-3"] }, async () => {
  const open = (by: string, url: string) => ({ by, name: "web_fetch", args: { url } });
  await restartWith({
    words: ["ok"],
    calls: [
      open("Go first", "https://a.invalid/1"),
      open("Go first", "https://a.invalid/2"),
      open("Go first", "https://b.invalid/"),
      open("Go second", "https://a.invalid/1"),
    ],
  });
  expect(await talk(await createChat(), "session", "Go first")).toHaveLength(2);
  expect(await talk(await createChat(), "session", "Go second")).toHaveLength(1);
});

test("images in a reply cannot be loaded from the internet", { tags: ["SAFE-9"] }, async () => {
  const response = await app.request(`${ORIGIN}/api/models`);
  const policy = response.headers.get("content-security-policy")!;
  expect(policy).toContain("img-src 'self' data: blob:");
  expect(policy).toContain("default-src 'self'");
});
