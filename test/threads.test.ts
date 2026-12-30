import { expect, test } from "vitest";
import type { ChatSummary, ExpertRequest, Message } from "../shared/chat.ts";
import { localDay } from "../shared/days.ts";
import type { ProjectDraft } from "../shared/projects.ts";
import type { Triggers } from "../shared/triggers.ts";
import type { UsageReport } from "../shared/usage.ts";
import type { Call, FakeOptions } from "./fake-azure.ts";
import { startFakeForge } from "./fake-forge.ts";
import { addExpert } from "./folders.ts";
import {
  app,
  azure,
  createChat,
  FIRST,
  get,
  ORIGIN,
  post,
  put,
  restartWith,
  settle,
  watchUntil,
} from "./harness.ts";
import { addDeveloper, allowAll, check, FAILED, openPullRequest } from "./published.ts";

const MANAGER = "Like the manager of an entertainer";
const STOCK = "Instructions for stock";
const SALES = "Instructions for sales";
/** What whoever is in charge gets once a part is done */
const ANSWERED = 'state=\\"done\\"';

const ask = (by: string, expert: string, title: string, more: object = {}): Call => ({
  by,
  name: "ask_expert",
  args: { expert, title, message: `Please: ${title}`, ...more },
});
const finish = (by: string, conclusion: string): Call => ({ by, name: "finish_request", args: { conclusion } });

/** tsukibito gives stock a topic, for which stock needs sales. */
const TOPIC = [ask(MANAGER, "stock", "Why stock is missing"), ask(STOCK, "sales", "What was sold")];

/** A reply that stays in progress until the test lets it go on */
const held = () => {
  const { promise: until, resolve: goOn } = Promise.withResolvers<void>();
  return { reply: { words: ["All ", "is said"], until }, goOn };
};

const say = (id: string, text: string) => post(`/api/chats/${id}/messages`, { text, model: FIRST });
const see = (id: string) => watchUntil(id, () => true);

async function addProject(draft: Partial<ProjectDraft> = {}): Promise<string> {
  const response = await post("/api/projects", { name: "Move the stock", ...draft });
  return (await response.json()).id;
}

/** Has two experts, and says something to tsukibito in a project of theirs. Returns the conversation. */
async function begin(options: Partial<FakeOptions>): Promise<string> {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  await restartWith({ words: ["ok"], calls: TOPIC, ...options });
  const id = await createChat({ project: await addProject() });
  await say(id, "Why is stock missing?");
  return id;
}

async function requests(): Promise<ChatSummary[]> {
  return (await get<ChatSummary[]>("/api/chats")).filter(({ request }) => request);
}

/** The state of each request by its title */
async function states(): Promise<Record<string, ExpertRequest["state"]>> {
  return Object.fromEntries((await requests()).map(({ title, request }) => [title, request!.state]));
}

async function find(title: string): Promise<ChatSummary> {
  await expect.poll(states).toHaveProperty([title]);
  return (await requests()).find((chat) => chat.title === title)!;
}

/** The tokens that were sent for a conversation */
async function used(id: string): Promise<number> {
  const { records } = await get<UsageReport>(`/api/usage?month=${localDay(new Date()).slice(0, "yyyy-mm".length)}`);
  return records.filter(({ chatId }) => chatId === id).reduce((sum, { input }) => sum + input, 0);
}

const describe = ({ role, text, results }: Message) =>
  results ? `${role}: ${results.map(({ title, text }) => `${title}: ${text}`).join(", ")}` : `${role}: ${text}`;

type Body = { instructions: string; tools: object[] };

/** What whoever has this in their instructions got last */
const lastTo = (who: string) =>
  azure.requests.findLast(({ body }) => JSON.stringify(body).includes(who))!.body as unknown as Body;

test("whoever is in charge of a topic asks others and goes on with their answers", { tags: ["THREAD-1", "THREAD-2"] }, async () => {
  const { reply, goOn } = held();
  // Whoever is in charge has to wait for the answer.
  const calls = [...TOPIC, finish(SALES, "Seven were sold"), finish(ANSWERED, "All were sold")];
  const id = await begin({ ...reply, calls });
  const part = await find("What was sold");
  await expect.poll(states).toEqual({ "Why stock is missing": "working", "What was sold": "working" });
  const thread = await find("Why stock is missing");
  expect(part.request).toMatchObject({ expert: "sales", helps: thread.id, askedBy: { chatId: thread.id } });
  expect(part.project).toBe(thread.project);

  goOn();
  await settle();
  expect(await states()).toEqual({ "Why stock is missing": "done", "What was sold": "done" });
  const { messages, queue } = await see(thread.id);
  expect(messages.map(describe)).toEqual([
    "user: Please: Why stock is missing",
    "request: What was sold",
    "assistant: All is said",
    "report: What was sold: All is said",
    "assistant: All is said",
  ]);
  expect(queue).toEqual([]);
  expect((await find("Why stock is missing")).request).toMatchObject({ conclusion: "All were sold" });

  // tsukibito hears only of the topic, once, and hasn't been needed in between.
  const above = await see(id);
  expect(above.queue.map(describe)).toEqual(["report: Why stock is missing: All is said"]);
  expect(azure.requests.filter(({ body }) => JSON.stringify(body).includes(MANAGER))).toHaveLength(2);
});

test("a question of the one who helps goes to whoever is in charge", { tags: ["THREAD-2", "THREAD-4"] }, async () => {
  await begin({ words: ["Which ones?"] });
  await settle();
  const { messages } = await see((await find("Why stock is missing")).id);
  expect(messages.map(describe).slice(-2)).toEqual(["report: What was sold: Which ones?", "assistant: Which ones?"]);
});

test("the thread needs the user when the one who helps needs a permission", { tags: ["THREAD-4", "THREAD-5"] }, async () => {
  const page = { by: SALES, name: "draw_graph", args: { title: "Sales", url: "https://example.com/sales.csv" } };
  const id = await begin({ calls: [...TOPIC, page] });
  await expect.poll(states).toEqual({ "Why stock is missing": "waiting", "What was sold": "waiting" });
  const [part, thread] = [await find("What was sold"), await find("Why stock is missing")];
  expect(part.request!.approvals).toMatchObject([{ kind: "page", site: "example.com" }]);
  // tsukibito hears nothing of it as long as the topic is open.
  await watchUntil(thread.id, ({ running, messages }) => !running && messages.at(-1)!.role === "assistant");
  expect((await see(id)).queue).toEqual([]);
  expect((await post(`/api/chats/${thread.id}/finish`, {})).status).toBe(400);

  // Without the one who helps, there is nothing to go on with. So it is up to the user.
  await post(`/api/chats/${part.id}/stop`, {});
  await settle();
  expect(await states()).toEqual({ "Why stock is missing": "waiting", "What was sold": "waiting" });
  expect((await find("Why stock is missing")).request).toMatchObject({ stopped: true });
  expect((await see(thread.id)).messages.at(-1)!.role).toBe("assistant");
});

test("an expert who helps can't ask others, nor the user to decide", { tags: ["THREAD-3", "THREAD-4"] }, async () => {
  await begin({});
  await settle();
  const toolsOf = (who: string) => JSON.stringify(lastTo(who).tools);
  expect(toolsOf(STOCK)).toContain('"ask_expert"');
  expect(toolsOf(STOCK)).toContain('"ask_for_decision"');
  expect(toolsOf(SALES)).not.toContain('"ask_expert"');
  expect(toolsOf(SALES)).not.toContain('"ask_for_decision"');
  expect(lastTo(SALES).instructions).toContain("Your answer goes to Stock");
  expect(lastTo(STOCK).instructions).toContain("- sales: Sales. Work about sales");
  expect(lastTo(STOCK).instructions).not.toContain("- stock: Stock");
});

test("an expert who helps verifies its work, but doesn't ask the user about it", { tags: ["THREAD-4", "DEV-44"] }, async () => {
  const repository = "repositories: [https://github.com/acme/pricer.git]\n";
  addExpert("stock", "Stock", repository);
  addExpert("sales", "Sales", repository);
  await restartWith({ words: ["ok"], calls: TOPIC });
  await say(await createChat({ project: await addProject() }), "Why is stock missing?");
  await settle();
  const toolsOf = (who: string) => JSON.stringify(lastTo(who).tools);
  for (const who of [STOCK, SALES]) expect(toolsOf(who)).toContain('"verify_condition"');
  expect(toolsOf(STOCK)).toContain('"ask_about_conditions"');
  expect(toolsOf(SALES)).not.toContain('"ask_about_conditions"');
});

test("help can be asked for only a few times until the user writes again", { tags: ["THREAD-3"] }, async () => {
  const parts = Array.from({ length: 6 }, (_, index) => ask(STOCK, "sales", `Part ${index + 1}`));
  await begin({ calls: [TOPIC[0]!, parts] });
  await settle();
  expect((await requests()).filter(({ request }) => request!.helps)).toHaveLength(5);
  expect(JSON.stringify(lastTo(STOCK))).toContain("only 5 times until the user writes again");

  await restartWith({ words: ["ok"], calls: [ask(STOCK, "sales", "One more")] });
  await say((await find("Why stock is missing")).id, "Go on");
  await settle();
  expect((await requests()).filter(({ request }) => request!.helps)).toHaveLength(6);
});

test("whoever has asked goes on when one part can't be had", { tags: ["THREAD-2"] }, async () => {
  await begin({ refuse: SALES });
  await settle();
  const { messages } = await see((await find("Why stock is missing")).id);
  const [report, answer] = messages.slice(-2);
  expect(report!.results).toMatchObject([{ title: "What was sold", state: "failed" }]);
  expect(answer).toMatchObject({ role: "assistant", text: "ok" });
});

test("stopping a thread stops those who help, and the user can go on with it", { tags: ["THREAD-5"] }, async () => {
  const { reply, goOn } = held();
  await begin(reply);
  const part = await find("What was sold");
  const thread = await find("Why stock is missing");
  await watchUntil(part.id, ({ messages }) => messages.some(({ role }) => role === "user"));
  await post(`/api/chats/${thread.id}/stop`, {});
  await expect.poll(states).toEqual({ "Why stock is missing": "waiting", "What was sold": "waiting" });
  goOn();
  await settle();
  expect((await find("Why stock is missing")).request).toMatchObject({ stopped: true });
  expect((await see(thread.id)).messages.some(({ role }) => role === "report")).toBe(false);

  await restartWith({ words: ["Seven"], calls: [finish(STOCK, "All were sold")] });
  await say(thread.id, "Leave sales out");
  await settle();
  expect(await states()).toMatchObject({ "Why stock is missing": "done" });
});

test("a part is deleted with its thread", { tags: ["THREAD-5"] }, async () => {
  await begin({});
  await settle();
  const { id: thread } = await find("Why stock is missing");
  expect(Object.keys(await states())).toHaveLength(2);
  await app.request(`${ORIGIN}/api/chats/${thread}`, { method: "DELETE" });
  expect(await states()).toEqual({});
});

test("a part goes on only in its thread", { tags: ["THREAD-1", "PROJ-20"] }, async () => {
  const id = await begin({});
  await settle();
  const { id: part } = await find("What was sold");
  const { id: thread } = await find("Why stock is missing");
  const calls = [ask(MANAGER, "sales", "What was sold", { request: part })];
  await restartWith({ words: ["ok"], calls });
  await say(id, "Ask sales again");
  await settle();
  expect(JSON.stringify(lastTo(MANAGER))).toContain(`Request ${part} is a part of request ${thread} to`);

  await restartWith({ words: ["Eight"], calls: [ask(STOCK, "sales", "What was sold", { request: part })] });
  await say(thread, "Ask sales again");
  await settle();
  expect(Object.keys(await states())).toHaveLength(2);
  expect((await see(thread)).messages.at(-2)!.results).toMatchObject([{ id: part, text: "Eight" }]);
});

test("the limit of automatic work holds for a thread as a whole", { tags: ["THREAD-3", "AUTO-3"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  // Each call takes 105 tokens.
  const look = { by: SALES, name: "find_requests", args: { words: "" } };
  const calls = [ask(STOCK, "sales", "What was sold"), ...Array.from({ length: 20 }, () => look)];
  await restartWith({ words: ["ok"], calls });
  const project = await addProject();
  await post("/api/triggers", {
    ...{ expert: "stock", project, title: "Daily count", message: "Count", enabled: false },
    ...{ when: { kind: "schedule", time: "12:00", days: [] }, maxTokens: 1000, maxRunsPerDay: 1 },
  });
  const [trigger] = (await get<Triggers>("/api/triggers")).triggers;
  await post(`/api/triggers/${trigger!.id}/run`, {});
  await settle();
  const part = await find("What was sold");
  expect(part.request!.problem).toEqual({ code: "token-limit", detail: "1000" });
  expect((await find("Daily count")).request!.problem).toEqual({ code: "token-limit", detail: "1000" });
});

test("the pull request of the one who helps belongs to the thread", { tags: ["THREAD-4", "DEV-15"] }, async () => {
  const forge = await startFakeForge();
  addDeveloper(forge);
  const copy = { by: "Instructions for dev", name: "open_repository", args: { repository: "pricer" } };
  await begin({ calls: [ask(MANAGER, "stock", "Prices"), ask(STOCK, "dev", "Round"), copy] });
  const part = await find("Round");
  await allowAll(part.id);
  await settle();
  await openPullRequest(part.id);
  await settle();

  const thread = await find("Prices");
  await put(`/api/chats/${thread.id}/on-comments`, { on: true });
  for (const title of ["Prices", "Round"]) expect((await find(title)).request).toMatchObject({ onComments: "begins" });
  await restartWith({ words: ["Corrected"] });
  forge.opinions.check_runs = [FAILED];
  await check(1);
  await settle();
  expect((await see(part.id)).messages.at(-1)).toMatchObject({ role: "assistant", text: "Corrected" });
  // Whoever is in charge gets to know of it with the next message. Nobody has asked them to go on.
  const { queue, messages } = await see(thread.id);
  expect(queue.flatMap(({ results = [] }) => results.map(({ text }) => text))).toEqual(["Corrected"]);
  expect(messages.at(-1)).toMatchObject({ role: "assistant", text: "ok" });
});

const takeOver = (id: string, expert: string | null) => put(`/api/chats/${id}/lead`, { expert });
const stepsOf = (by: string): Call => ({ by, name: "show_steps", args: { steps: ["Look", "Count", "Order"], done: 1 } });

test("someone else takes over a thread with all that has come of it", { tags: ["THREAD-7"] }, async () => {
  const calls = [ask(MANAGER, "stock", "Why stock is missing"), stepsOf(STOCK)];
  const id = await begin({ words: ["The count is wrong"], calls });
  await settle();
  const { id: before } = await find("Why stock is missing");
  await say(before, "Use the figures of May");
  await settle();
  const asked = azure.requests.length;
  const response = await takeOver(before, "sales");
  expect(response.status).toBe(200);
  const { id: after } = await response.json();
  expect(after).not.toBe(before);

  // It is the same thread, and nobody has begun with anything.
  const [thread, part] = [after, before].map((id) => async () => (await requests()).find((chat) => chat.id === id)!);
  expect(await thread!()).toMatchObject({
    title: "Why stock is missing",
    request: { expert: "sales", state: "waiting", steps: { done: 1 }, askedBy: { chatId: id } },
  });
  expect((await thread!()).request!.parts).toMatchObject([{ id: before, expert: "stock" }]);
  expect((await part!()).request).toMatchObject({ helps: after, expert: "stock" });
  const said = [
    "user: Please: Why stock is missing",
    "steps: ",
    "assistant: The count is wrong",
    "user: Use the figures of May",
    "assistant: The count is wrong",
    "handover: ",
  ];
  const state = await see(after);
  expect(state.before.map(describe)).toEqual(said);
  expect(state.before.at(-1)).toMatchObject({ handover: { from: "stock", to: "sales" } });
  expect(state.messages).toEqual([]);
  expect(azure.requests).toHaveLength(asked);

  // It hears of all that with the first message, once. A restart in between changes nothing.
  await restartWith({ words: ["Order more"], calls: [finish(SALES, "More is ordered")] });
  await say(after, "Go on");
  await settle();
  const sent = JSON.stringify(lastTo(SALES));
  for (const text of ["instead of Stock", "Please: Why stock", "figures of May", "count is wrong", "1 are done"]) {
    expect(sent.split(text)).toHaveLength(2);
  }
  const later = await see(after);
  expect(later.before.map(describe)).toEqual(said);
  expect(later.messages.map(describe)).toEqual(["user: Go on", "steps: ", "assistant: Order more"]);
  expect((await see(id)).queue.map(describe).at(-1)).toContain("Why stock is missing: Order more");
  await say(after, "Thanks");
  await settle();
  expect(JSON.stringify(lastTo(SALES)).split("instead of Stock")).toHaveLength(2);
  expect((await thread!()).request).toMatchObject({ state: "waiting" });

  // What the former one is asked for later belongs to their part, and not to what was said before.
  await restartWith({ words: ["Counted again"], calls: [ask(SALES, "stock", "Count again", { request: before })] });
  await say(after, "Count again");
  await settle();
  expect((await see(before)).messages.at(-1)).toMatchObject({ text: "Counted again" });
  expect((await see(after)).before.map(describe)).toEqual(said);
  expect(await requests()).toHaveLength(2);
});

test("an open question and the answers of others go to whoever takes over", { tags: ["THREAD-7", "ASK-4"] }, async () => {
  const questions = [{
    ...{ question: "Which month counts?", reason: "It is complete" },
    options: [{ label: "May", recommended: true }, { label: "June" }],
  }];
  const decide = { by: ANSWERED, name: "ask_for_decision", args: { questions } };
  await begin({ words: ["Seven"], calls: [...TOPIC, finish(SALES, "Seven were sold"), decide] });
  await settle();
  const { id: before, inquiry } = await find("Why stock is missing");
  expect(inquiry).toMatchObject({ questions });
  const { id: helper } = await find("What was sold");
  const { id: second } = await (await takeOver(before, null)).json();
  expect((await see(second)).before.at(-1)).toMatchObject({ handover: { from: "stock", to: null } });
  const { id: after } = await (await takeOver(second, "sales")).json();
  const all = await requests();
  expect(all.find(({ id }) => id === after)).toMatchObject({
    ...{ inquiry: { id: inquiry!.id, questions }, request: { expert: "sales", state: "waiting" } },
  });
  // All of them stay together, whoever has asked them.
  for (const id of [before, helper]) {
    expect(all.find((chat) => chat.id === id)).toMatchObject({ request: { helps: after } });
  }
  // tsukibito has had nothing to do with it.
  expect(all).toHaveLength(3);
  const { before: said } = await see(after);
  expect(said.flatMap(({ handover = [] }) => handover)).toEqual([{ from: "stock", to: "sales" }]);

  await post(`/api/chats/${after}/inquiry`, { id: inquiry!.id, answers: ["May"] });
  await settle();
  const sent = JSON.stringify(lastTo(SALES));
  expect(sent).toContain("Which month counts?");
  expect((await see(after)).messages[0]).toMatchObject({ role: "user", text: "May" });
  expect((await requests()).find(({ id }) => id === after)!.inquiry).toBeUndefined();
});

test("a thread is taken over only while nobody is at work, and by who is in the project", { tags: ["THREAD-7"] }, async () => {
  addExpert("other", "Other");
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  const { reply, goOn } = held();
  await restartWith({ ...reply, calls: TOPIC });
  const id = await createChat({ project: await addProject({ experts: ["stock", "sales"] }) });
  await say(id, "Why is stock missing?");
  const { id: part } = await find("What was sold");
  const { id: thread } = await find("Why stock is missing");
  const refused = async (id: string, expert: string | null) => (await (await takeOver(id, expert)).json()).error.code;
  expect(await refused(thread, "sales")).toBe("busy");
  goOn();
  await settle();
  expect(await refused(thread, "other")).toBe("expert-not-in-project");
  expect(await refused(thread, "stock")).toBe("bad-request");
  expect(await refused(part, "stock")).toBe("bad-request");
  expect(await refused(id, "stock")).toBe("chat-not-found");
  expect(Object.keys(await states())).toHaveLength(2);
});

test("the title that the user gives a thread stays", { tags: ["THREAD-8"] }, async () => {
  await begin({});
  await settle();
  const { id } = await find("Why stock is missing");
  const title = "Find the missing stock";
  expect((await put(`/api/chats/${id}/title`, { title: `  ${title} ` })).status).toBe(204);
  expect((await put(`/api/chats/${id}/title`, { title: " " })).status).toBe(400);
  expect((await put("/api/chats/none/title", { title })).status).toBe(404);

  await say(id, "Go on");
  await settle();
  await restartWith({ words: ["ok"] });
  await expect.poll(states).toHaveProperty([title]);
  const found = await get<ChatSummary[]>("/api/chats?q=missing+stock+find");
  expect(found.map(({ title }) => title)).toContain(title);

  const { id: next } = await (await put(`/api/chats/${id}/lead`, { expert: "sales" })).json();
  expect((await find(title)).request!.expert).toBe("sales");
  expect((await requests()).find((chat) => chat.id === next)!.title).toBe(title);
});

test("a title is suggested from what a thread is about, and isn't saved", { tags: ["THREAD-8"] }, async () => {
  const answers = ['"Find the missing stock."', " ** \n"];
  await begin({ calls: [...TOPIC, finish(SALES, "Four boxes")], judge: () => answers.shift()! });
  await settle();
  const { id } = await find("Why stock is missing");
  const before = await used(id);
  const suggest = () => post(`/api/chats/${id}/title-suggestion`, {});
  expect(await (await suggest()).json()).toEqual({ title: "Find the missing stock" });
  await expect.poll(states).toHaveProperty(["Why stock is missing"]);
  const [asked] = azure.judged;
  expect(asked!.text).toContain("Please: Why stock is missing");
  // What the user has said to tsukibito can be about other threads.
  expect(asked!.text).not.toContain("Why is stock missing?");
  expect(await used(id)).toBeGreaterThan(before);

  const refused = await suggest();
  expect((await refused.json()).error.code).toBe("no-title");
  expect((await post("/api/chats/none/title-suggestion", {})).status).toBe(404);
});
