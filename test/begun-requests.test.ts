import { expect, onTestFinished, test } from "vitest";
import { findModel } from "../server/modelNames.ts";
import type { ChatSummary, Message, ModelOption } from "../shared/chat.ts";
import { startFakeAzure, type Call } from "./fake-azure.ts";
import { addExpert } from "./folders.ts";
import {
  app,
  azure,
  createChat,
  FIRST,
  FIRST_NAME,
  get,
  ORIGIN,
  post,
  put,
  restartWith,
  SECOND,
  SECOND_NAME,
  settle,
  watchUntil,
  WITH_CLAUDE,
} from "./harness.ts";

// Which request work goes to: a new one, with the model that the user names, or one that is there already.

const MANAGER = "Like the manager of an entertainer";
const STOCK = "Instructions for stock";
const SALES = "Instructions for sales";
const ITSELF = "You do one request that fits none of them";
/** Words of the name of the second model */
const NAMED = WITH_CLAUDE ? "Sonnet" : "GPT 4.1";

const ask = (title: string, more: object = {}): Call => ({
  ...{ by: MANAGER, name: "ask_expert" },
  args: { expert: "stock", title, message: `Please: ${title}`, ...more },
});
const begin = (by: string, title: string, more: object = {}): Call => ({
  ...{ by, name: "start_request" },
  args: { title, message: `Please: ${title}`, ...more },
});
const finish = (by: string, conclusion: string): Call => ({ by, name: "finish_request", args: { conclusion } });

const say = (id: string, text: string, model = FIRST, effort?: string) =>
  post(`/api/chats/${id}/messages`, { text, model, effort });
const see = (id: string) => watchUntil(id, () => true);
const remove = (path: string) => app.request(ORIGIN + path, { method: "DELETE", headers: { origin: ORIGIN } });
const chats = () => get<ChatSummary[]>("/api/chats");
const find = async (title: string) => (await chats()).find((chat) => chat.request && chat.title === title);
const answers = (messages: Message[]) => messages.flatMap(({ results = [] }) => results.map(({ title, text }) => `${title}: ${text}`));

/** Says something and waits until everybody has done their part. */
async function talk(id: string, text: string): Promise<void> {
  await say(id, text);
  await settle();
}

const lastFrom = (who: string) => azure.requests.map(({ body }) => JSON.stringify(body)).findLast((body) => body.includes(who))!;

/** The model and the effort with which the expert has got a text */
function sentWith(text: string): (string | undefined)[] {
  const isMeant = ({ body }: { body: object }) => [STOCK, text].every((each) => JSON.stringify(body).includes(each));
  const { model, reasoning } = azure.requests.find(isMeant)!.body as { model: string; reasoning?: { effort?: string } };
  return [model, reasoning?.effort];
}
const bodies = () => azure.requests.map(({ body }) => JSON.stringify(body));
const lastBody = () => bodies().at(-1)!;

test("finds the model that the user means", { tags: ["REQ-9"] }, () => {
  const option = (id: string, name: string, provider: ModelOption["provider"]) => ({ id, name, provider, efforts: [] });
  const options = [
    option("auto", "Auto", "copilot"),
    option("gpt-6", "GPT-6", "copilot"),
    option("gpt-6-luna", "GPT-6 Luna", "copilot"),
    option("claude-opus-5.6", "Claude Opus 5.6", "copilot"),
    option("claude-sonnet-5.6", "Claude Sonnet 5.6", "copilot"),
    option("claude-sonnet-5", "Claude Sonnet 5", "copilot"),
    option("claude/opus", "Opus 5.6", "claude"),
    option("azure/gpt-6", "gpt-6", "azure"),
  ];
  const found = (named: string, near = "auto") => findModel(options, named, near).id;
  expect(found("Luna")).toBe("gpt-6-luna");
  expect(found("ＧＰＴ－６")).toBe("gpt-6");
  // One of the same supplier, unless the id says which
  expect(found("opus")).toBe("claude-opus-5.6");
  expect(found("Opus 5.6", "claude/sonnet")).toBe("claude/opus");
  expect(found("gpt-6", "azure/gpt-6")).toBe("azure/gpt-6");
  expect(found("azure/gpt-6")).toBe("azure/gpt-6");
  expect(() => found("sonnet")).toThrow("claude-sonnet-5.6, claude-sonnet-5. Take the newest");
  // It isn't at hand from this supplier, but from only one other.
  expect(found("luna", "claude/opus")).toBe("gpt-6-luna");
  expect(() => found("Gemini")).toThrow('There is no model "Gemini". There are: auto, gpt-6, gpt-6-luna');
});

test("a request is done with the model and the effort that the user names", { tags: ["REQ-9", "CONF-11", "CONF-12"] }, async () => {
  addExpert("stock", "Stock", `model: ${FIRST}\neffort: low\n`);
  const calls = [
    [ask("Named", { model: NAMED }), ask("Harder", { model: FIRST, effort: "max" }), ask("Usual")],
    ask("Unknown", { model: "Gemini" }),
  ];
  await restartWith({ words: ["ok"], calls });
  await talk(await createChat(), "Go");
  // The second one has no levels with Azure OpenAI, and the first none above "high".
  expect(sentWith("Please: Named")).toEqual([SECOND_NAME, WITH_CLAUDE ? "low" : undefined]);
  expect(sentWith("Please: Harder")).toEqual([FIRST_NAME, WITH_CLAUDE ? "max" : "high"]);
  expect(sentWith("Please: Usual")).toEqual([FIRST_NAME, "low"]);

  // tsukibito can tell the user, and hears what went wrong.
  const heard = bodies().find((body) => body.includes("There is no model"))!;
  expect(heard).toMatch(/Model: [^\\]+\\+nEffort: /);
  expect(heard).toContain(SECOND);
  expect(await find("Unknown")).toBeUndefined();
});

test("a request that goes on can change its model, but not the supplier", { tags: ["REQ-9", "REQ-11", "CLAUDE-4"] }, async () => {
  addExpert("stock", "Stock");
  const other = await startFakeAzure({ words: ["No"] });
  onTestFinished(() => other.close());
  // Together, both suppliers are there.
  const more = WITH_CLAUDE ? { azure: { baseUrl: other.url, models: [{ id: "gpt-5" }] } } : undefined;
  await restartWith({ words: ["ok"], calls: [ask("Count", { effort: "high" })] }, more);
  const first = await createChat();
  await talk(first, "Count the pears");
  const { id } = (await find("Count"))!;

  const again = (changed: object) => ask("Count", { request: id.slice(-8), ...changed });
  await restartWith({ words: ["ok"], calls: [again({ model: NAMED }), again({ effort: "low" }), again({ model: "azure/gpt-5" })] }, more);
  await talk(first, "Again with the other one");
  const { messages, model, effort } = await see(id);
  expect(model).toBe(WITH_CLAUDE ? SECOND : FIRST);
  // The second model of Azure OpenAI has no levels.
  expect(effort).toBe(WITH_CLAUDE ? "low" : null);
  expect(messages.filter(({ role }) => role === "user")).toHaveLength(WITH_CLAUDE ? 3 : 4);
  expect(bodies().some((body) => body.includes("can't go on with that model"))).toBe(WITH_CLAUDE);
  // The screen finds the request by the short id.
  expect((await see(first)).messages.filter(({ requestId }) => requestId && id.endsWith(requestId))).toHaveLength(3);
});

test("the user has another request begun from one", { tags: ["REQ-10", "REQ-9"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  // All at once, because "Count pears" has the same instructions and would take the next call
  const begun = [
    begin(STOCK, "Look at sales", { expert: "sales", model: NAMED }),
    begin(STOCK, "Count pears"),
    begin(STOCK, "Write a mail", { expert: "" }),
    begin(STOCK, "Ask nobody", { expert: "nobody" }),
  ];
  const calls = [begun, finish(SALES, "Seven")];
  await restartWith({ words: ["ok"], calls });
  const id = await createChat({ expert: "stock" });
  await talk(id, "Do three other things on their own");
  const [sales, pears, mail] = await Promise.all(["Look at sales", "Count pears", "Write a mail"].map(find));
  expect([sales, pears, mail].map((chat) => chat!.request!.expert)).toEqual(["sales", "stock", null]);
  for (const chat of [sales, pears, mail]) {
    expect(chat!.request).toMatchObject({ apart: true, askedBy: { chatId: id } });
    expect(chat!.request!.helps).toBeUndefined();
  }
  expect((await see(sales!.id)).model).toBe(SECOND);
  // The one where the user has asked has no parts, and shows the answers without a reply.
  const { messages, queue } = await see(id);
  expect((await chats()).find((chat) => chat.id === id)!.request!.parts).toBeUndefined();
  expect(answers(queue)).toContain("Look at sales: ok");
  expect(messages.map(({ role }) => role)).toEqual(["user", "request", "request", "request", "request", "assistant"]);
  expect(bodies().some((body) => body.includes("There are: sales, stock"))).toBe(true);

  // They stay when it is gone.
  expect((await remove(`/api/chats/${id}`)).status).toBe(204);
  expect(await find("Look at sales")).toMatchObject({ request: { state: "done", conclusion: "Seven" } });
});

test("a request is in the list as soon as the user has sent it", { tags: ["REQ-1"] }, async () => {
  addExpert("stock", "Stock");
  const { promise: until, resolve: goOn } = Promise.withResolvers<void>();
  await restartWith({ words: ["ok"], until });
  const id = await createChat({ expert: "stock" });
  await say(id, "Count the pears");
  expect(await chats()).toMatchObject([{ id, title: "Count the pears", request: { expert: "stock", state: "working" } }]);
  goOn();
  await settle();
  expect(await chats()).toMatchObject([{ id, title: "Count the pears" }]);
});

test("a request of its own goes on when the one before is stopped", { tags: ["REQ-10"] }, async () => {
  addExpert("stock", "Stock");
  const { promise: until, resolve: goOn } = Promise.withResolvers<void>();
  await restartWith({ words: ["All ", "is said"], until, calls: [begin(STOCK, "Count pears")] });
  const id = await createChat({ expert: "stock" });
  await say(id, "Count the pears on their own");
  await expect.poll(async () => (await find("Count pears"))?.request?.state).toBe("working");
  await post(`/api/chats/${id}/stop`, {});
  await watchUntil(id, ({ running }) => !running);
  expect((await find("Count pears"))!.request!.state).toBe("working");
  goOn();
  await settle();
  expect(answers((await see(id)).queue)).toEqual(["Count pears: All is said"]);
  // The user can answer it from there, too.
  const { id: other } = (await find("Count pears"))!;
  expect((await post(`/api/chats/${other}/replies`, { text: "And the apples?", from: id })).ok).toBe(true);
  await settle();
  expect((await see(other)).messages.at(-2)).toMatchObject({ role: "user", text: "And the apples?" });
});

test("nobody but the user has one begun", { tags: ["REQ-10"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["ok"], calls: [ask("Count"), begin(STOCK, "Count more")] });
  await talk(await createChat(), "Count the pears");
  expect(await find("Count")).toBeDefined();
  expect(await find("Count more")).toBeUndefined();
  expect(bodies().some((body) => body.includes("they haven't asked for it"))).toBe(true);
});

test("a request of its own moves along, and stays with whoever takes over", { tags: ["REQ-10", "PROJ-17", "THREAD-7"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  const project = (await (await post("/api/projects", { name: "Move the stock" })).json()).id as string;
  await restartWith({ words: ["ok"], calls: [begin(STOCK, "Count pears"), begin(STOCK, "Count plums")] });
  const id = await createChat({ expert: "stock" });
  await talk(id, "Count the pears and the plums on their own");
  const { id: pears } = (await find("Count pears"))!;
  // One request can begin the next.
  await restartWith({ words: ["ok"], calls: [begin(STOCK, "Count apples")] });
  await talk(pears, "Count the apples on their own");
  expect((await put(`/api/chats/${id}/project`, { project })).ok).toBe(true);
  for (const title of ["Count pears", "Count plums", "Count apples"]) expect((await find(title))!.project).toBe(project);

  const { id: next } = await (await put(`/api/chats/${id}/lead`, { expert: "sales" })).json();
  expect((await find("Count pears"))!.request).toMatchObject({ apart: true, askedBy: { chatId: next } });
  expect((await chats()).find((chat) => chat.id === next)!.request!.parts).toMatchObject([{ id, expert: "stock" }]);
});

test("tsukibito gets the requests that it can go on with", { tags: ["REQ-11"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  const project = (await (await post("/api/projects", { name: "Move the stock" })).json()).id as string;
  await restartWith({
    words: ["ok"],
    calls: [[ask("Count pears"), ask("Look at sales", { expert: "sales" })], finish(STOCK, "12 pears")],
  });
  await talk(await createChat({ ongoing: true }), "Both, please");
  expect(lastBody()).not.toContain("Requests by now");
  const [pears, sales] = [(await find("Count pears"))!, (await find("Look at sales"))!];
  expect([pears, sales].map(({ request }) => request!.state)).toEqual(["done", "waiting"]);
  // The user has seen how it ended.
  await see(pears.id);
  const alone = await createChat({ expert: "stock" });
  await talk(alone, "What I ask\nmyself");
  expect(lastBody()).not.toContain("Requests by now");

  // What is open comes first. Nothing goes from one place to another.
  const list = async (options: object) => {
    await talk(await createChat(options), "Hello");
    return /Requests by now.*?(?=\\n<)/.exec(lastBody())?.[0].split("\\n");
  };
  const lines = await list({ ongoing: true });
  expect(lines).toEqual([
    "Requests by now: id | title | expert | state",
    `${alone.slice(-8)} | What I ask myself | stock | waiting`,
    `${sales.id.slice(-8)} | Look at sales | sales | waiting`,
    expect.stringMatching(new RegExp(`^${pears.id.slice(-8)} \\| Count pears \\| stock \\| done \\d{4}-\\d\\d-\\d\\d: 12 pears$`)),
  ]);
  expect(await list({ project })).toBeUndefined();

  // The user has put it away, and only the first message has the list.
  await put(`/api/chats/${pears.id}/tidied`, { tidied: true });
  const id = await createChat();
  await talk(id, "Hello");
  expect(lastBody()).not.toContain("Count pears");
  await talk(id, "And now?");
  expect(lastBody().match(/Requests by now/g)).toHaveLength(1);
});

test("the list of requests stays short", { tags: ["REQ-11"] }, async () => {
  addExpert("stock", "Stock");
  const titles = Array.from({ length: 5 }, (_, index) => `Count of shelf ${index} ${"with everything on it ".repeat(5)}`);
  const calls = [titles.map((title) => ask(title)), titles.map((title) => ask(title)), titles.map((title) => ask(title))];
  await restartWith({ words: ["ok"], calls });
  await talk(await createChat(), "Count them");
  await talk(await createChat(), "Hello");
  expect(lastBody()).toContain("Requests by now, 12 of 15:");
  expect(lastBody().match(/\| Count of shelf \d with[^|]{30,50}… \| stock/g)).toHaveLength(12);
});

test("tsukibito does a request itself outside of projects", { tags: ["REQ-12"] }, async () => {
  const calls = [ask("Compare prices", { expert: undefined }), finish(ITSELF, "Pears are cheaper")];
  await restartWith({ words: ["ok"], calls });
  const id = await createChat({ ongoing: true });
  await talk(id, "Compare the prices in the background");
  const { project, request } = (await find("Compare prices"))!;
  expect([project, request]).toEqual([undefined, expect.objectContaining({ expert: null, state: "done", conclusion: "Pears are cheaper" })]);
  expect(answers((await see(id)).queue)).toEqual(["Compare prices: ok"]);
});

test("tsukibito has work done in the project that it belongs to", { tags: ["REQ-13", "REQ-11", "PROJ-20", "PROJ-2"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  const add = async (draft: object) => (await (await post("/api/projects", draft)).json()).id as string;
  const about = { goal: "Everything is counted\nby May", instructions: "Count twice", repositories: ["https://github.com/acme/shelves.git"] };
  const move = await add({ name: "Move the stock", experts: ["stock"], ...about });
  const month = await add({ name: "Month end" });
  await put(`/api/projects/${await add({ name: "Old one" })}/state`, { state: "archived" });
  const calls = [
    [ask("Count pears", { project: "stock" }), ask("Count plums")],
    [ask("Look at sales", { expert: "sales", project: move }), ask("Look", { project: "Old one" })],
  ];
  await restartWith({ words: ["ok"], calls });
  const id = await createChat({ ongoing: true });
  await talk(id, "Both, please");
  const [first] = azure.requests.map(({ body }) => JSON.stringify(body)).filter((body) => body.includes("Both, please"));
  const listed = /Projects by now.*?(?=\\n<)/.exec(first!)![0].split("\\n");
  expect(listed).toEqual([
    "Projects by now: id | name | goal | experts | repositories",
    `${month} | Month end |  | all | `,
    `${move} | Move the stock | Everything is counted by May | stock | shelves`,
  ]);

  // It keeps to the rules there, and the answer comes to where it was asked for.
  const [pears, plums] = [(await find("Count pears"))!, (await find("Count plums"))!];
  expect([pears.project, plums.project]).toEqual([move, undefined]);
  const heard = (title: string) => azure.requests.map(({ body }) => JSON.stringify(body)).find((body) => body.includes(STOCK) && body.includes(`Please: ${title}`))!;
  expect([heard("Count pears"), heard("Count plums")].map((body) => body.includes("Count twice"))).toEqual([true, false]);
  expect(answers((await see(id)).queue).toSorted()).toEqual(["Count pears: ok", "Count plums: ok"]);
  expect(lastFrom(MANAGER)).toContain(`\\"sales\\" is not in this project, but stock. The user can add it at #project/${move}/settings`);
  expect(lastFrom(MANAGER)).toContain('No project has the words \\"Old one\\"');

  // Outside of projects, it goes on with a request of any of them.
  await restartWith({ words: ["ok"], calls: [ask("Count pears", { request: pears.id.slice(-8), message: "Once more" })] });
  await talk(await createChat(), "The pears again");
  expect(lastFrom(MANAGER)).toContain(`${pears.id.slice(-8)} | Count pears | stock in Move the stock | waiting`);
  expect(lastFrom(STOCK)).toContain("Once more");
  expect((await find("Count pears"))!.project).toBe(move);
  expect(await chats()).toHaveLength(4);
});
