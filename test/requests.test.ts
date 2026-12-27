import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { ChatState, ChatSummary } from "../shared/chat.ts";
import { addExpert, write } from "./folders.ts";
import {
  app,
  azure,
  createChat,
  FIRST,
  FIRST_NAME,
  home,
  ORIGIN,
  post,
  restartWith,
  settle,
  SECOND,
  SECOND_NAME,
  watchUntil,
  WITH_CLAUDE,
} from "./harness.ts";

const MANAGER = "ask_expert";
const STOCK = "Instructions for stock";
const SALES = "Instructions for sales";

const ask = (expert: string, title: string, more: object = {}) => ({
  by: MANAGER,
  name: "ask_expert",
  args: { expert, title, message: `Please: ${title}`, ...more },
});

const bodies = (who: string) =>
  azure.requests.map(({ body }) => JSON.stringify(body)).filter((body) => body.includes(who));

async function talk(id: string, text: string): Promise<ChatState> {
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.at(-1)?.role !== "user");
  await settle();
  return watchUntil(id, () => true);
}

async function requests(query = ""): Promise<ChatSummary[]> {
  const response = await app.request(`${ORIGIN}/api/chats?${new URLSearchParams({ q: query })}`);
  const chats: ChatSummary[] = await response.json();
  return chats.filter(({ request }) => request);
}

test("work goes to several experts at the same time", { tags: ["EXPERT-4"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  await restartWith({
    words: ["o", "k"],
    delayMs: 300,
    calls: [[ask("stock", "Count"), ask("sales", "Total")]],
  });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Both, please", model: FIRST });

  const states = async () => (await requests()).map(({ request }) => request!.state);
  await expect.poll(states).toEqual(["working", "working"]);
  await settle();
  const { messages, queue } = await watchUntil(id, () => true);
  expect(messages.map(({ role }) => role)).toEqual(["user", "request", "request", "assistant"]);
  expect(queue.flatMap(({ results }) => results!.map(({ title }) => title)).sort()).toEqual(["Count", "Total"]);
});

test(
  "tsukibito continues an earlier request in the same conversation",
  { tags: ["EXPERT-5", "REQ-4"] },
  async () => {
    addExpert("stock", "Stock");
    await restartWith({ words: ["ok"], calls: [ask("stock", "Count")] });
    const id = await createChat();
    await talk(id, "Count");
    const [first] = await requests();

    await restartWith({
      words: ["ok"],
      calls: [
        { by: MANAGER, name: "find_requests", args: { words: "count" } },
        ask("stock", "Count", { request: first!.id, message: "And the pears?" }),
      ],
    });
    await talk(id, "And the pears?");
    expect(bodies(MANAGER)[1]).toContain(first!.id);
    expect(await requests()).toMatchObject([{ id: first!.id }]);
    const [followUp] = bodies(STOCK);
    expect(followUp).toContain("Please: Count");
    expect(followUp).toContain("And the pears?");
  },
);

test("the user and tsukibito are told why an expert failed", { tags: ["EXPERT-6"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["ok"], calls: [ask("stock", "Count")], refuse: STOCK });
  const id = await createChat();
  const { queue } = await talk(id, "Count");
  const problem = { code: "unexpected", detail: expect.stringContaining("out of order") };
  expect(queue).toMatchObject([{ role: "report", results: [{ title: "Count", state: "failed", problem }] }]);

  const { messages } = await talk(id, "What happened?");
  expect(messages.at(-2)).toMatchObject({ text: "What happened?", results: [{ state: "failed", problem }] });
  expect(bodies(MANAGER).at(-1)).toContain("out of order");
});

test(
  "an expert uses the model and MCP servers in its settings",
  { tags: ["EXPERT-9"] },
  async () => {
    addExpert("stock", "Stock", `model: ${SECOND}\nmcpServers: [shop]\n`);
    addExpert("sales", "Sales", "mcpServers: []\n");
    const server = { command: process.execPath, args: [join(import.meta.dirname, "fake-mcp.mjs")] };
    await restartWith(
      { words: ["ok"], calls: [ask("stock", "Count"), ask("sales", "Total")] },
      { mcpServers: { shop: server, other: server } },
    );
    await talk(await createChat(), "Both, please");

    const [stock] = bodies(STOCK);
    expect(stock).toContain(`"model":"${SECOND_NAME}"`);
    // The tools of a server are only named until the model looks for them.
    const toolsOf = (name: string) =>
      new RegExp(WITH_CLAUDE ? `${name}-stock` : `mcp_server_id\\W+${name}\\b`);
    expect(stock).toMatch(toolsOf("shop"));
    expect(stock).not.toMatch(toolsOf("other"));
    const [sales] = bodies(SALES);
    expect(sales).toContain(`"model":"${FIRST_NAME}"`);
    expect(sales).not.toMatch(toolsOf("(shop|other)"));
  },
);

test("an expert sees past requests only to itself", { tags: ["REQ-4"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  const sales = await createChat({ expert: "sales" });
  await talk(sales, "Total of apples");
  await talk(await createChat({ expert: "stock" }), "Number of apples");

  await restartWith({
    words: ["ok"],
    calls: [
      { name: "find_requests", args: { words: "apples" } },
      { name: "read_request", args: { id: sales } },
    ],
  });
  await talk(await createChat({ expert: "stock" }), "What did we do before?");
  const seen = bodies(STOCK).at(-1);
  expect(seen).toContain("Number of apples");
  expect(seen).not.toContain("Total of apples");
});

test(
  "what one request adds to the index is known to the next one",
  { tags: ["KNOW-1", "TOKEN-1"] },
  async () => {
    const folder = addExpert("stock", "Stock");
    const edit = {
      path: join(folder, "knowledge", "index.md"),
      old_str: "- [facts]",
      new_str: "- [pears](pears.md): bags\n- [facts]",
    };
    await restartWith({ words: ["ok"], calls: [{ name: "edit", args: edit }] });
    const first = await createChat({ expert: "stock" });
    await post(`/api/chats/${first}/messages`, { text: "Learn about pears", model: FIRST });
    const { approvals } = await watchUntil(first, (s) => s.approvals.length > 0);
    await post(`/api/chats/${first}/approvals/${approvals[0]!.id}`, { decision: "once" });
    await watchUntil(first, (s) => !s.running);

    azure.requests.length = 0;
    await talk(await createChat({ expert: "stock" }), "Pears?");
    const [body] = bodies(STOCK);
    expect(body).toContain("- [pears](pears.md): bags");
    expect(body).toContain("When counting stock");
    expect(body).not.toContain("Body of the facts");
    expect(body).not.toContain("Body of the skill");
  },
);

test("an expert follows a skill in its folder", { tags: ["KNOW-2"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["ok"], calls: [{ name: "skill", args: { skill: "count" } }] });
  await talk(await createChat({ expert: "stock" }), "Count");
  expect(bodies(STOCK).at(-1)).toContain("Body of the skill for stock");
});

test("tsukibito receives only the answer of an expert", { tags: ["TOKEN-2"] }, async () => {
  const folder = addExpert("stock", "Stock");
  const view = { by: STOCK, name: "view", args: { path: join(folder, "knowledge", "facts.md") } };
  const finish = { by: STOCK, name: "finish_request", args: { conclusion: "Done" } };
  await restartWith({ words: ["The ", "answer"], calls: [ask("stock", "Count", { follow_up: true }), view, finish] });
  await talk(await createChat(), "Count");
  expect(bodies(STOCK).at(-1)).toContain("Body of the facts");
  const manager = bodies(MANAGER).join();
  expect(manager).toContain("The answer");
  expect(manager).not.toContain("Body of the facts");
});

test(
  "tsukibito is not told about an expert that cannot be used",
  { tags: ["EXPERT-2"] },
  async () => {
    addExpert("stock", "Stock");
    write("experts/half-written/EXPERT.md", "---\nname: Half\n---\n");
    await talk(await createChat(), "Hello");
    expect(bodies(MANAGER)[0]).toContain("Work about stock");
    expect(bodies(MANAGER)[0]).not.toContain("half-written");
  },
);

test("an edited expert is used without a restart", { tags: ["EXPERT-1"] }, async () => {
  const folder = addExpert("stock", "Stock");
  await talk(await createChat({ expert: "stock" }), "Hello");
  write("experts/stock/EXPERT.md", "---\nname: Stock\ndescription: x\n---\n\nRewritten\n");
  await talk(await createChat({ expert: "stock" }), "Hello");
  expect(bodies("Rewritten")).toHaveLength(1);

  // Windows doesn't delete a folder while Claude Code runs in it, so close the conversations.
  for (const { id } of await requests()) await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE" });
  rmSync(folder, { recursive: true });
  const experts = await (await app.request(`${ORIGIN}/api/experts`)).json();
  expect(experts).toEqual([]);
});

test("a deleted request is forgotten", { tags: ["CHAT-9"] }, async () => {
  addExpert("stock", "Stock");
  const id = await createChat({ expert: "stock" });
  await talk(id, "Count");
  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE" });
  expect(await requests()).toEqual([]);
  expect(await requests("Count")).toEqual([]);
  expect(readFileSync(join(home, "requests.json"), "utf8")).not.toContain(id);
});
