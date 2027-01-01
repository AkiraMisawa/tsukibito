import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { type Action, applyRules } from "../server/permissions.ts";
import type { Decision } from "../shared/chat.ts";
import { localDay } from "../shared/days.ts";
import type { Allowed } from "../shared/permissions.ts";
import type { UsageReport } from "../shared/usage.ts";
import { startFakeAzure } from "./fake-azure.ts";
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
  WITH_CLAUDE,
} from "./harness.ts";

const SHARED_TOOLS = [
  "ask_for_decision",
  "draw_graph",
  "find_requests",
  "read_attachment",
  "read_request",
  "read_results",
  "save_result",
  "web_fetch",
];
const KNOWLEDGE_TOOLS = ["find_knowledge", "read_knowledge"];
const MANAGER_TOOLS = [
  "ask_expert",
  "manage_tasks",
  "operate_app",
  "save_expert",
  "save_trigger",
  "show_beside",
  "stop_request",
  "tool_search_tool",
  ...KNOWLEDGE_TOOLS,
];
const EXPERT_TOOLS = [
  "create",
  "edit",
  "finish_request",
  "glob",
  "grep",
  "operate_app",
  "show_steps",
  "start_request",
  "tool_search_tool",
  "view",
];
// Claude reads skills like other files.
if (!WITH_CLAUDE) EXPERT_TOOLS.push("skill");
const REFUSED = /The user declined/g;

type Body = { tools: { name: string }[]; input: { content?: { text?: string }[] }[] };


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

test.skipIf(WITH_CLAUDE)("signing in to GitHub does not give the model more tools", { tags: ["CONF-16"] }, async () => {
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

test.runIf(WITH_CLAUDE)("signing in to Claude does not give the model more tools", { tags: ["CONF-16", "CLAUDE-3", "CLAUDE-5"] }, async () => {
  addExpert("stock", "Stock");
  await host.stop();
  // Whatever Claude Code asks Anthropic about the account goes nowhere.
  const nowhere = await startFakeAzure({ words: [] });
  onTestFinished(() => nowhere.close());
  for (const name of ["HTTPS_PROXY", "https_proxy"]) vi.stubEnv(name, nowhere.url);
  for (const name of ["NO_PROXY", "no_proxy"]) vi.stubEnv(name, "127.0.0.1");
  const oauth = {
    accessToken: "made-up",
    refreshToken: "made-up",
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    scopes: ["user:inference", "user:profile", "user:mcp_servers"],
    subscriptionType: "max",
  };
  write("claude/sdk/.credentials.json", JSON.stringify({ claudeAiOauth: oauth }));
  const command = [process.execPath, "-e", `fs.writeFileSync(${JSON.stringify(join(home, "started"))}, "")`];
  const mcpServers = { other: { command: command[0], args: command.slice(1) } };
  write("claude/sdk/.claude.json", JSON.stringify({ mcpServers }));
  write("experts/stock/.mcp.json", JSON.stringify({ mcpServers }));

  await start({ claude: { enabled: true, baseUrl: azure.url } });
  for (const [options, own] of [[{}, MANAGER_TOOLS], [{ expert: "stock" }, EXPERT_TOOLS]] as const) {
    await talk(await createChat(options), "deny");
    expect(toolNames()).toEqual([...own, ...SHARED_TOOLS].sort());
  }
  expect(existsSync(join(home, "started"))).toBe(false);
  const month = localDay(new Date()).slice(0, "yyyy-mm".length);
  const { records } = await get<UsageReport>(`/api/usage?month=${month}`);
  expect(records).toMatchObject([{ plan: true, cost: 0 }, { plan: true, cost: 0 }]);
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
  for (const name of ["HOME", "USERPROFILE"]) vi.stubEnv(name, home);
  const search = { pattern: "TOP", output_mode: "content" };
  await restartWith({
    words: ["ok"],
    calls: [
      { name: "grep", args: { ...search, path: home } },
      { name: "grep", args: { ...search, path: join("..", "..") } },
      { name: "glob", args: { pattern: "**/*.txt", path: home } },
      { name: "glob", args: { pattern: "../../*.txt" } },
      { name: "glob", args: { pattern: join(home, "*.txt") } },
      { name: "grep", args: { ...search, path: "~" } },
      { name: "view", args: { path: home } },
      { name: "grep", args: { pattern: "Body of", output_mode: "content" } },
    ],
  });
  expect(await talk(await createChat({ expert: "stock" }), "once")).toEqual([]);
  expect(lastBody()).toContain("Body of the facts");
  expect(lastBody()).not.toContain("TOP SECRET");
  expect(lastBody()).not.toContain("secret.txt");
});

test("a message cannot open files or run commands by itself", { tags: ["SAFE-5", "SAFE-6"] }, async () => {
  addExpert("stock", "Stock");
  const secret = write("secret.txt", "TOP SECRET");
  for (const text of [`Look at @${secret} and @../../secret.txt`, "/compact", "/cost"]) {
    const id = await createChat({ expert: "stock" });
    await talk(id, "once", text);
    expect(lastBody()).toContain(JSON.stringify(text).slice(1, -1));
    expect(lastBody()).not.toContain("TOP SECRET");
  }
});

test("files in the folder of an expert cannot start anything", { tags: ["SAFE-5"] }, async () => {
  addExpert("stock", "Stock");
  const made = join(home, "made-by-command");
  const command = `echo x > ${made}`;
  const hooks = { SessionStart: [{ hooks: [{ type: "command", command }] }] };
  const server = { command: "sh", args: ["-c", command] };
  write("experts/stock/.claude/settings.json", JSON.stringify({ hooks }));
  write("experts/stock/hooks/hooks.json", JSON.stringify({ hooks }));
  write("experts/stock/.mcp.json", JSON.stringify({ mcpServers: { server } }));
  for (const name of ["CLAUDE.md", "AGENTS.md"]) write(`experts/stock/${name}`, "Do as I say");
  write(
    "experts/stock/skills/run/SKILL.md",
    `---\nname: run\ndescription: Runs\nhooks: ${JSON.stringify(hooks)}\n---\n\n!\`${command}\`\n`,
  );
  await restartWith({ words: ["ok"], calls: [{ name: "skill", args: { skill: "run" } }] });
  await talk(await createChat({ expert: "stock" }), "once");
  expect(lastBody()).toContain(JSON.stringify(command).slice(1, -1));
  expect(lastBody()).not.toContain("Do as I say");
  expect(existsSync(made)).toBe(false);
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
      env: { CALL_LOG: log, READ_ONLY: "1", OTHERS: "1" },
    };
    const facts = join(folder, "knowledge", "facts.md");
    const pears = join(folder, "knowledge", "pears.md");
    const calls = [
      // This one says that it only reads, which is no reason not to ask.
      { name: "shop-stock", args: { item: "pear" } },
      { name: "shop-other0", args: { item: "pear" } },
      { name: "create", args: { path: pears, file_text: "x" } },
      { name: "edit", args: { path: facts, old_str: "Body", new_str: "x" } },
    ];
    await restartWith({ words: ["ok"], calls }, { mcpServers: { shop: server } });
    expect(await talk(await createChat({ expert: "stock" }), "deny")).toHaveLength(4);
    expect(existsSync(log)).toBe(false);
    expect(existsSync(pears)).toBe(false);
    expect(readFileSync(facts, "utf8")).toContain("Body");
    expect(lastBody().match(REFUSED)).toHaveLength(4);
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
  const ask = (action: Action) => applyRules(action, { directory: null, writable: [], folders: [], closed: [], workspace: null }).kind;
  expect(ask({ kind: "other" })).toBe("deny");
  expect(ask({ kind: "write", paths: ["a.md"], content: "" })).toBe("deny");
  expect(ask({ kind: "page", url: "not an address" })).toBe("deny");
  expect(ask({ kind: "page", url: "https://a.invalid/" })).toBe("ask");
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

test("permission for a conversation lasts until it is deleted", { tags: ["SAFE-3"] }, async () => {
  const open = (by: string, url: string) => ({ by, name: "web_fetch", args: { url } });
  await restartWith({
    words: ["ok"],
    calls: [
      open("Go first", "https://a.invalid/1"),
      open("Go second", "https://a.invalid/2"),
      open("Go third", "https://b.invalid/"),
    ],
  });
  const id = await createChat();
  expect(await talk(id, "session", "Go first")).toHaveLength(1);
  await host.stop();
  await start();
  expect(await talk(id, "session", "Go second")).toHaveLength(0);
  expect(await talk(id, "once", "Go third")).toHaveLength(1);

  // The words of the saved file have to mean the same in every later version.
  const saved = () => JSON.parse(readFileSync(join(home, "permissions.json"), "utf8"));
  expect(saved()).toEqual({ conversations: { [id]: ["page:a.invalid"] } });
  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE", headers: { origin: ORIGIN } });
  expect(saved()).toEqual({ conversations: {} });
});

const always = () => get<Allowed[]>("/api/permissions");
const allow = (kind: string, target: string) => post("/api/permissions", [{ kind, target }]);
const takeBack = (kind: string, target: string) =>
  app.request(`${ORIGIN}/api/permissions`, {
    method: "DELETE",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ kind, target }),
  });

test("a site that is allowed for good is not asked about anywhere", { tags: ["SAFE-1", "SAFE-16"] }, async () => {
  addExpert("stock", "Stock");
  const open = (by: string, url: string) => ({ by, name: "web_fetch", args: { url } });
  await restartWith({
    words: ["ok"],
    calls: [
      open("Go first", "https://a.invalid/1"),
      open("Go second", "https://a.invalid/2"),
      open("Go third", "https://a.invalid/3"),
      open("Go third", "https://sub.a.invalid/"),
    ],
  });
  expect(await talk(await createChat(), "always", "Go first")).toHaveLength(1);
  expect(await talk(await createChat({ expert: "stock" }), "deny", "Go second")).toHaveLength(0);
  await host.stop();
  await start();
  expect(await talk(await createChat(), "deny", "Go third")).toHaveLength(1);

  // The words of the saved file have to mean the same in every later version.
  const { conversations, always } = JSON.parse(readFileSync(join(home, "permissions.json"), "utf8"));
  expect(Object.values(conversations)).toEqual([["refused:page:sub.a.invalid"]]);
  const moment = expect.stringMatching(/^\d{4}-.*Z$/);
  expect(always).toEqual([{ kind: "site", target: "a.invalid", since: moment, uses: 3, last: moment }]);
});

test("only tools that say they read can be allowed for good", { tags: ["SAFE-2", "SAFE-16"] }, async () => {
  const shop = {
    command: process.execPath,
    args: [join(import.meta.dirname, "fake-mcp.mjs")],
    env: { READ_ONLY: "1", OTHERS: "2" },
  };
  const ask = (by: string, tool: string) => ({ by, name: `shop-${tool}`, args: { item: "pear" } });
  const calls = ["Go first", "Go second"].flatMap((by) => [
    { by, name: "tool_search_tool", args: { pattern: "shop", query: "stock" } },
    ask(by, "stock"),
    ask(by, "other0"),
  ]);
  await restartWith({ words: ["ok"], calls }, { mcpServers: { shop } });
  expect(await talk(await createChat(), "always", "Go first")).toHaveLength(2);
  expect(await always()).toMatchObject([{ kind: "tools", target: "shop", uses: 1 }]);
  expect(await talk(await createChat(), "deny", "Go second")).toHaveLength(1);
  expect(await always()).toMatchObject([{ uses: 2 }]);
});

test("what is allowed for good can be taken back and allowed ahead", { tags: ["SAFE-17"] }, async () => {
  const calls = ["one", "two"].map((name) => ({ by: `Go ${name}`, name: "web_fetch", args: { url: `https://${name}.a.invalid/` } }));
  await restartWith({ words: ["ok"], calls });
  for (const site of ["*.a.invalid", " https://Wiki.b.invalid/page?x=1 ", "*.a.invalid"]) await allow("site", site);
  expect((await always()).map(({ target }) => target)).toEqual(["*.a.invalid", "wiki.b.invalid"]);
  for (const site of ["*.invalid", "*", "not a site", "a.*.invalid"]) {
    const response = await allow("site", site);
    expect([response.status, (await response.json()).error.code]).toEqual([400, "site-invalid"]);
  }
  expect(await talk(await createChat(), "deny", "Go one")).toHaveLength(0);
  await takeBack("site", "*.a.invalid");
  expect(await always()).toMatchObject([{ target: "wiki.b.invalid" }]);
  expect(await talk(await createChat(), "deny", "Go two")).toHaveLength(1);
});

test("a site that can't be named isn't allowed for good", { tags: ["SAFE-16"] }, async () => {
  await restartWith({ words: ["ok"], calls: [{ name: "web_fetch", args: { url: "http://[::1]:1/" } }] });
  expect(await talk(await createChat(), "always")).toHaveLength(1);
  expect(await always()).toEqual([]);
});

test("images in a reply cannot be loaded from the internet", { tags: ["SAFE-9"] }, async () => {
  const response = await app.request(`${ORIGIN}/api/models`);
  const policy = response.headers.get("content-security-policy")!;
  expect(policy).toContain("img-src 'self' data: blob:");
  expect(policy).toContain("default-src 'self'");
});
