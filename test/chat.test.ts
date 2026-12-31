import { once } from "node:events";
import { globSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { basename, join } from "node:path";
import { setTimeout } from "node:timers/promises";
import {
  CopilotClient,
  type CopilotSession,
  type PermissionHandler,
  type PermissionRequestResult,
} from "@microsoft/copilot-sdk";
import { expect, onTestFinished, test, vi } from "vitest";
import { toUpload } from "../server/attachments.ts";
import { Chat } from "../server/chat.ts";
import type { Session } from "../server/engine.ts";
import type { Judge, Judgement } from "../server/judge.ts";
import { Conditions } from "../server/conditions.ts";
import { LineNotes } from "../server/lineNotes.ts";
import { JudgedSteps } from "../server/judgedSteps.ts";
import { Offers } from "../server/offers.ts";
import type { Verdict } from "../server/permissions.ts";
import { PermissionStore } from "../server/permissionStore.ts";
import { Requests } from "../server/requests.ts";
import type { OpenCopy } from "../server/openCopies.ts";
import { SecretGuard } from "../server/secretGuard.ts";
import { type Question, type ChatState, type ChatSummary, emptyChat } from "../shared/chat.ts";
import type { Step, Target } from "../shared/permissions.ts";
import { addExpert } from "./folders.ts";
import {
  app,
  azure,
  createChat,
  FIRST,
  FIRST_NAME,
  get,
  home,
  host,
  ORIGIN,
  post,
  restartWith,
  SECOND,
  SECOND_NAME,
  start,
  watchUntil,
  WITH_CLAUDE,
} from "./harness.ts";
import { answerMcp } from "./mcp-answers.ts";
import {
  FULL_WIDTH_TEXT,
  HALF_WIDTH_QUERY,
  JAPANESE_TEXT,
  JAPANESE_TEXT_IN_SHIFT_JIS,
} from "./multilingual.ts";

const openPage = (url: string) => ({ name: "web_fetch", args: { url } });
const texts = (state: ChatState) => state.messages.map(({ role, text }) => [role, text]);

test("streams the reply to a message", { tags: ["CHAT-1"] }, async () => {
  const id = await createChat();
  const partial = watchUntil(id, (s) => s.messages.at(-1)?.text === "Cer");
  const finished = watchUntil(id, (s) => !s.running && s.messages.length === 2);

  expect((await post(`/api/chats/${id}/messages`, { text: "Please", model: FIRST })).status).toBe(202);

  expect((await partial).running).toBe(true);
  expect(texts(await finished)).toEqual([
    ["user", "Please"],
    ["assistant", "Certainly"],
  ]);
  expect(azure.requests).toMatchObject([
    {
      path: WITH_CLAUDE ? "/v1/messages" : "/openai/v1/responses",
      apiKey: "test-key",
      body: { model: FIRST_NAME },
    },
  ]);
});

test("continues after a change of model and after a restart", { tags: ["CHAT-3", "CHAT-4"] }, async () => {
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "First", model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.length === 2);
  await post(`/api/chats/${id}/messages`, { text: "Second", model: SECOND });
  await watchUntil(id, (s) => !s.running && s.messages.length === 4);

  await host.stop();
  await start();

  const restored = await watchUntil(id, () => true);
  expect(restored.model).toBe(SECOND);
  expect(texts(restored)).toEqual([
    ["user", "First"],
    ["assistant", "Certainly"],
    ["user", "Second"],
    ["assistant", "Certainly"],
  ]);
  expect(azure.requests.map(({ body }) => body.model)).toEqual([FIRST_NAME, SECOND_NAME]);
});

test("finds conversations by their text and forgets deleted ones", { tags: ["CHAT-7", "CHAT-8", "CHAT-9"] }, async () => {
  const fx = await createChat();
  await post(`/api/chats/${fx}/messages`, { text: FULL_WIDTH_TEXT, model: FIRST });
  await watchUntil(fx, (s) => !s.running);
  const travel = await createChat();
  await post(`/api/chats/${travel}/messages`, { text: "Plan a trip", model: FIRST });
  await watchUntil(travel, (s) => !s.running);
  await createChat(); // Not listed, because nothing was sent

  const ids = async (query: string) => {
    const response = await app.request(`${ORIGIN}/api/chats?q=${encodeURIComponent(query)}`);
    return (await response.json()).map(({ id }: { id: string }) => id);
  };
  expect(await ids("")).toEqual([travel, fx]);
  expect(await ids(`${HALF_WIDTH_QUERY} certainly`)).toEqual([fx]);
  expect(await ids("missing")).toEqual([]);

  await app.request(`${ORIGIN}/api/chats/${fx}`, { method: "DELETE" });
  expect(await ids("")).toEqual([travel]);
  expect((await app.request(`${ORIGIN}/api/chats/${fx}/events`)).status).toBe(404);
});

test("the date of a conversation is the one of its last message", { tags: ["CHAT-7"] }, async () => {
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Hello", model: FIRST });
  await watchUntil(id, (s) => !s.running);
  const list = () => get<ChatSummary[]>("/api/chats");
  const [before] = await list();
  expect(Date.parse(before!.updatedAt)).toBeGreaterThan(Date.parse(before!.startedAt));

  // Closing and opening it are not worth a new date.
  await setTimeout(50);
  await restartWith({ words: ["Yes"] });
  expect(await list()).toEqual([before]);
  await watchUntil(id, () => true);
  expect(await list()).toEqual([before]);
});

test("lists and searches more conversations than the SDK reads at once", { tags: ["CHAT-7", "CHAT-8"] }, async () => {
  const ids = await Promise.all(Array.from({ length: 12 }, () => createChat()));
  await Promise.all(
    ids.map(async (id) => {
      await post(`/api/chats/${id}/messages`, { text: "Plan a trip", model: FIRST });
      await watchUntil(id, (s) => !s.running);
    }),
  );
  const found = await Promise.all([
    get<ChatSummary[]>("/api/chats"),
    get<ChatSummary[]>("/api/chats?q=trip"),
    get<ChatSummary[]>("/api/chats?q=plan"),
  ]);
  expect(found.map(({ length }) => length)).toEqual([12, 12, 12]);
});

test("passes attached images and text on in a form the model can read", { tags: ["FILE-1", "FILE-3"] }, async () => {
  const id = await createChat();
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const files = [
    { name: "screen.png", data: png },
    { name: "stock.csv", data: JAPANESE_TEXT_IN_SHIFT_JIS.toString("base64") },
  ];
  await post(`/api/chats/${id}/messages`, { text: "", model: FIRST, files });

  const finished = await watchUntil(id, (s) => !s.running);
  expect(finished.messages[0]!.files).toEqual(["screen.png", "stock.csv"]);
  const input = JSON.stringify(azure.requests[0]!.body.input);
  expect(input).toContain(`data:image/png;base64,${png}`);
  expect(input).toContain(JAPANESE_TEXT);
  // It can name them, but has nothing left to open.
  expect(input).toContain('<attached-file name=\\"screen.png\\"/>');
  expect(input).not.toContain("open-with");
});

test("refuses attachments it can't read and says why", { tags: ["FILE-2"] }, async () => {
  const id = await createChat();
  const files = [{ name: "a.zip", data: Buffer.from("PK\x03\x04\0\0").toString("base64") }];
  const response = await post(`/api/chats/${id}/messages`, { text: "Look", model: FIRST, files });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "attachment-unreadable", detail: "a.zip" },
  });
});

test("refuses files that are too large together", { tags: ["FILE-2"] }, async () => {
  const id = await createChat();
  const data = Buffer.alloc(8 * 1024 * 1024).toString("base64");
  const files = ["a.pdf", "b.pdf", "c.pdf", "d.pdf"].map((name) => ({ name, data }));
  const response = await post(`/api/chats/${id}/messages`, { text: "Read", model: FIRST, files });
  expect(response.status).toBe(413);
  expect((await response.json()).error.code).toBe("attachments-too-large");
});

test("stops a reply", { tags: ["CHAT-2"] }, async () => {
  await restartWith({ words: Array(200).fill("a"), delayMs: 50 });

  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "A long story", model: FIRST });
  await watchUntil(id, (s) => (s.messages.at(-1)?.text.length ?? 0) > 3);
  await post(`/api/chats/${id}/stop`, {});

  const stopped = await watchUntil(id, (s) => !s.running);
  expect(stopped.error).toBeNull();
  expect(stopped.messages.at(-1)!.text.length).toBeLessThan(200);
});

test("asks before it opens a page, but not again for an allowed site", { tags: ["SAFE-1", "SAFE-3", "SAFE-4"] }, async () => {
  // .invalid never exists, so nothing outside is contacted.
  const opens = ["https://a.invalid/1", "https://b.invalid/2", "https://b.invalid/3"];
  await restartWith({ words: ["Yes"], calls: opens.map(openPage) });

  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "How much is a pound?", model: FIRST });
  const decide = async (site: string, decision: string) => {
    const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
    expect(approvals).toMatchObject([{ kind: "page", site }]);
    await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision });
  };
  await decide("a.invalid", "deny");
  await decide("b.invalid", "session");
  await watchUntil(id, (s) => !s.running);

  const [, denied, ...fetched] = azure.requests.map(({ body }) => JSON.stringify(body.input.at(-1)));
  expect(denied).toContain("declined");
  expect(fetched).toHaveLength(2);
  for (const result of fetched) expect(result).toMatch(/Failed to fetch|ENOTFOUND|refused/);
});

test("stops while it waits for an answer", { tags: ["CHAT-2"] }, async () => {
  await restartWith({ words: ["Yes"], calls: [openPage("https://a.invalid/")] });

  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "How much is a pound?", model: FIRST });
  await watchUntil(id, (s) => s.approvals.length > 0);
  await post(`/api/chats/${id}/stop`, {});

  expect((await watchUntil(id, (s) => !s.running)).approvals).toEqual([]);
});

type ChatOptions = ConstructorParameters<typeof Chat>[1];

/** A conversation whose agent does nothing by itself */
function openStub(change: Partial<Session> = {}, options: Partial<ChatOptions> = {}): Chat {
  const session: Session = {
    id: "a",
    state: emptyChat,
    on: () => {},
    switchTo: async () => {},
    send: async () => {},
    openFolders: async () => {},
    siteAccess: async () => "asked",
    openSite: async () => {},
    stop: async () => {},
    close: async () => {},
    ...change,
  };
  const permissions = new PermissionStore(join(home, "permissions.json"));
  const judged = new JudgedSteps(join(home, "passed.json"));
  return new Chat(session, {
    access: { directory: home, writable: [], folders: [], closed: [], workspace: null },
    programs: [],
    opened: [],
    copies: () => [],
    home,
    permissions,
    secrets: new SecretGuard(home, host.config, () => {}),
    judged,
    offers: new Offers(join(home, "offers.json"), judged, permissions),
    conditions: new Conditions(new Requests(join(home, "requests.json")), () => {}),
    lineNotes: new LineNotes(new Requests(join(home, "requests.json")), () => {}),
    onOpened: () => {},
    // Only the user decides.
    judge: { active: false } as Judge,
    basis: null,
    before: [],
    complete: (message) => message,
    onEvent: () => {},
    ...options,
  });
}

test("a question leaves the screen when its answer would come too late", { tags: ["CHAT-13"] }, async () => {
  const chat = openStub();
  const givenUp = new AbortController();
  const verdict = chat.review({ kind: "page", url: "https://a.invalid/" }, givenUp.signal);
  await expect.poll(() => chat.state.approvals).toMatchObject([{ kind: "page", site: "a.invalid" }]);
  const [question] = chat.state.approvals;
  givenUp.abort();
  expect(chat.state.approvals).toEqual([]);
  expect(await verdict).toMatchObject({ allowed: false });
  expect(chat.answer(question!.id, "once")).toBe(false);
});

test("what the judge decides too late doesn't count", { tags: ["CHAT-13", "SAFE-19"] }, async () => {
  const decided = Promise.withResolvers<Judgement>();
  const chat = openStub({}, { judge: { active: true, decide: () => decided.promise } as unknown as Judge });
  const givenUp = new AbortController();
  const verdict = chat.review({ kind: "page", url: "https://a.invalid/" }, givenUp.signal);
  givenUp.abort();
  const step: Step = { kind: "page", site: "a.invalid", url: "https://a.invalid/" };
  decided.resolve({ decision: "allow", reason: "It helps.", step });
  expect(await verdict).toMatchObject({ allowed: false });
  expect(chat.state).toMatchObject({ approvals: [], judged: { passed: 0 } });
});

test("the judge decides once about the same connection of a command", { tags: ["DEV-6", "SAFE-27"] }, async () => {
  const asked: Question[] = [];
  const decide = async (question: Question): Promise<Judgement> => {
    asked.push(question);
    const step = question as Step;
    const isKnown = step.kind === "network" && step.site === "registry.invalid";
    return { decision: isKnown ? "allow" : "stop", reason: "It gets the packages.", step };
  };
  const judged = new JudgedSteps(join(home, "passed.json"));
  const access = { directory: home, writable: [], folders: [], closed: [], workspace: home };
  const chat = openStub({}, { access, judged, judge: { active: true, decide } as unknown as Judge });
  const run = (command: string) => chat.review({ kind: "command", command, sandboxed: true });
  const connect = (site: string) => chat.review({ kind: "network", site });
  const stop = { allowed: false, reason: expect.stringContaining("It gets the packages.") };

  for (const command of ["one", "two", "three", "npm ci"]) await run(command);
  const all = await Promise.all([connect("registry.invalid"), connect("registry.invalid"), connect("a.invalid")]);
  expect(all).toEqual([{ allowed: true }, { allowed: true }, stop]);
  // A command that tries again doesn't bring the question to the user.
  for (let count = 0; count < 5; count++) expect(await connect("a.invalid")).toEqual(stop);
  const commands = ["two", "three", "npm ci"];
  expect(asked).toEqual([
    { kind: "network", site: "registry.invalid", commands },
    { kind: "network", site: "a.invalid", commands },
  ]);

  // Another command could send something to the same site.
  await run("node send.js");
  expect(await connect("registry.invalid")).toEqual({ allowed: true });
  expect(asked).toHaveLength(3);

  // What the user allows holds for all connections.
  judged.allow(chat.id, judged.list(chat.id).flatMap(({ id, stopped }) => (stopped ? id : [])));
  await chat.send("Go on", "gpt-5");
  for (let count = 0; count < 2; count++) expect(await connect("a.invalid")).toEqual({ allowed: true });
  expect(asked).toHaveLength(3);
});

test("an agent that only tries the same again ends up with the user", { tags: ["SAFE-24"] }, async () => {
  const decide = vi.fn(async (question: Question): Promise<Judgement> => ({
    ...{ decision: "stop", reason: "It isn't needed." },
    step: question as Step,
  }));
  const chat = openStub({}, { judge: { active: true, decide } as unknown as Judge });
  const open = () => chat.review({ kind: "page", url: "https://a.invalid/" });
  for (let count = 1; count < 20; count++) expect(await open()).toMatchObject({ allowed: false });
  expect(chat.state.approvals).toEqual([]);
  void open();
  await expect.poll(() => chat.state.approvals).toMatchObject([{ kind: "page", doubt: "It isn't needed." }]);
  expect(decide).toHaveBeenCalledOnce();
});

/** A conversation that has a copy of a repository, for which the user has allowed `target` for good */
function openCopy(
  target: Pick<Target, "kind" | "target">,
  options: { foreign?: boolean; siteAccess?: "opened" | "asked"; copy?: OpenCopy } = {},
) {
  const repository = "forge.invalid/acme/pricer";
  const directory = join(home, "work", "a", "pricer");
  const { foreign, siteAccess = "asked", copy = { name: "pricer", place: repository, directory } } = options;
  const permissions = new PermissionStore(join(home, "permissions.json"));
  permissions.allow({ ...target, repository });
  const access = { directory: home, writable: [], folders: [], closed: [], workspace: home, foreign };
  const chat = openStub({ siteAccess: async () => siteAccess }, { access, permissions, copies: () => [copy] });
  return { chat, copy, run: (command: string) => chat.review({ kind: "command", command, sandboxed: true }) };
}

test("a command that is allowed for good asks nobody", { tags: ["DEV-23", "DEV-24"] }, async () => {
  const allowed = { kind: "command", target: "npm test" } as const;
  const { chat, copy } = openCopy(allowed);
  const inCopy = (command: string) => `cd "${copy.directory}" && ${command}`;
  expect(chat.leaves(inCopy("npm test"))).toBe(true);
  expect(chat.leaves(inCopy("npm test -- --watch"))).toBe(false);
  expect(chat.leaves(`cd "${home}" && npm test`)).toBe(false);
  // It was allowed for one repository only.
  const elsewhere = { ...copy, place: "forge.invalid/acme/stock" };
  expect(openCopy(allowed, { copy: elsewhere }).chat.leaves(inCopy("npm test"))).toBe(false);
  // The review agent works on the code of others.
  expect(openCopy(allowed, { foreign: true }).chat.leaves(inCopy("npm test"))).toBe(false);
  // Saved by hand, or by an older app
  expect(openCopy({ kind: "command", target: "git push" }).chat.leaves(inCopy("git push"))).toBe(false);
});

test("a site that is open still asks when a command sends something", { tags: ["DEV-24", "DEV-6"] }, async () => {
  const site = "registry.invalid";
  const { chat, copy, run } = openCopy({ kind: "connection", target: site }, { siteAccess: "opened" });
  await chat.openFor(copy.place);
  expect(await run("npm ci")).toEqual({ allowed: true });
  const verdict = run("curl -d @a.txt https://a.invalid");
  await expect.poll(() => chat.state.approvals).toMatchObject([
    { kind: "network", site, commands: ["curl -d @a.txt https://a.invalid"], isFinal: true },
  ]);
  chat.answer(chat.state.approvals[0]!.id, "deny");
  expect(await verdict).toMatchObject({ allowed: false });
});

test.skipIf(WITH_CLAUDE)("Copilot gets no answer that it doesn't wait for", { tags: ["CHAT-13"] }, async () => {
  const answers: PermissionRequestResult[] = [];
  let session: CopilotSession | undefined;
  const { createSession } = CopilotClient.prototype;
  const spy = vi.spyOn(CopilotClient.prototype, "createSession");
  onTestFinished(() => spy.mockRestore());
  spy.mockImplementation(async function (this: CopilotClient, config) {
    const onRequest: PermissionHandler = async (...given) => {
      const answer = await config.permissions!.onRequest!(...given);
      answers.push(answer as PermissionRequestResult);
      return answer;
    };
    return (session = await createSession.call(this, {
      ...config,
      permissions: { ...config.permissions, onRequest },
    }));
  });
  const pages = ["a", "b", "c"].map((name) => openPage(`https://${name}.invalid/`));
  await restartWith({ words: ["Yes"], calls: pages });
  const id = await createChat();
  const ask = async () => {
    await post(`/api/chats/${id}/messages`, { text: "How much is a pound?", model: FIRST });
    return watchUntil(id, (s) => s.approvals.length > 0);
  };

  await ask();
  await post(`/api/chats/${id}/stop`, {});
  await watchUntil(id, (s) => !s.running);
  await expect.poll(() => answers).toEqual([{ kind: "no-result" }]);

  // It can also give up by itself.
  await ask();
  await session!.abort();
  await watchUntil(id, (s) => s.approvals.length === 0);
  await expect.poll(() => answers).toEqual([{ kind: "no-result" }, { kind: "no-result" }]);
});

test("a conversation also closes if its agent doesn't answer any more", { tags: ["PROJ-31"] }, async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  onTestFinished(() => void vi.useRealTimers());
  const close = vi.fn(async () => {});
  const chat = openStub({ stop: () => new Promise(() => {}), close });
  await chat.send("Count", FIRST);
  const closed = chat.close();
  await vi.advanceTimersByTimeAsync(4000);
  expect(close).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2000);
  await closed;
  expect(close).toHaveBeenCalled();
  expect(chat.state.running).toBe(false);
});

test("allows nothing while a reply is being stopped", { tags: ["CHAT-2"] }, async () => {
  const stopped = Promise.withResolvers<void>();
  const chat = openStub({ stop: () => stopped.promise });
  const read = () => chat.review({ kind: "read", path: "EXPERT.md" });
  await chat.send("Count", FIRST);
  expect(await read()).toEqual({ allowed: true });

  const stopping = chat.stop();
  const heard = vi.fn<(verdict: Verdict) => void>();
  const asked = read().then(heard);
  await setTimeout(20);
  // An answer would have the agent go on.
  expect(heard).not.toHaveBeenCalled();
  stopped.resolve();
  await Promise.all([stopping, asked]);
  expect(heard).toHaveBeenCalledWith({ allowed: false, reason: "The work was stopped." });

  await chat.send("Go on", FIRST);
  expect(await read()).toEqual({ allowed: true });
});

test("a site that a command may reach once is asked for again later", { tags: ["SAFE-3"] }, async () => {
  const permissions = new PermissionStore(join(home, "permissions.json"));
  const access = { directory: home, writable: [], folders: [], closed: [], workspace: home };
  const open = () => {
    const asked: string[] = [];
    const onEvent: ChatOptions["onEvent"] = (event, chat) => {
      if (event.type !== "asked") return;
      asked.push(event.approval.id);
      queueMicrotask(() => chat.answer(event.approval.id, "once"));
    };
    const chat = openStub({}, { access, permissions, onEvent });
    const connect = () => chat.review({ kind: "network", site: "a.invalid" });
    return { asked, connect };
  };
  for (const { asked, connect } of [open(), open()]) {
    expect(await connect()).toEqual({ allowed: true });
    expect(await connect()).toEqual({ allowed: true });
    expect(asked).toHaveLength(1);
  }
});

test("one answer is enough for all questions that it covers", { tags: ["SAFE-3"] }, async () => {
  const chat = openStub();
  for (const [decision, site] of [["session", "a.invalid"], ["always", "b.invalid"]] as const) {
    const asked = [1, 2].map((page) => chat.review({ kind: "page", url: `https://${site}/${page}` }));
    const other = chat.review({ kind: "page", url: "https://c.invalid/" });
    await expect.poll(() => chat.state.approvals).toHaveLength(3);
    chat.answer(chat.state.approvals[0]!.id, decision);
    expect(await Promise.all(asked)).toEqual([{ allowed: true }, { allowed: true }]);
    expect(chat.state.approvals).toMatchObject([{ site: "c.invalid" }]);
    chat.answer(chat.state.approvals[0]!.id, "deny");
    expect(await other).toMatchObject({ allowed: false });
  }
});

test("uses the tools of an MCP server after asking", { tags: ["SAFE-2", "CONF-6"] }, async () => {
  vi.stubEnv("SHOP_NAME", "Main Street");
  const mcpServers = {
    shop: {
      command: process.execPath,
      args: [join(import.meta.dirname, "fake-mcp.mjs")],
      env: { SHOP: "${env:SHOP_NAME}" },
    },
    broken: { command: "tsukibito-no-such-command" },
  };
  const calls = ["apples", "pears"].map((item) => ({ name: "shop-stock", args: { item } }));
  await restartWith({ words: ["Yes"], calls }, { mcpServers });

  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Do we have apples?", model: FIRST });
  const asking = await watchUntil(id, (s) => s.approvals.length > 0);
  expect(asking.approvals).toMatchObject([{ kind: "tool", server: "shop", tool: "stock" }]);
  expect(Object.keys(asking.brokenServers)).toEqual(["broken"]);
  await post(`/api/chats/${id}/approvals/${asking.approvals[0]!.id}`, { decision: "session" });

  // The second call is for the same tool, so it isn't asked about.
  await watchUntil(id, (s) => !s.running);
  expect(JSON.stringify(azure.requests[2]!.body.input)).toMatch(/3 apples \(Main Street\).*3 pears/);
});

test("reaches an MCP server at an address, with a token from the environment", { tags: ["CONF-6", "CONF-15"] }, async () => {
  vi.stubEnv("SHOP_TOKEN", "secret");
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== "Bearer secret") {
      res.writeHead(401, { "www-authenticate": "Bearer" }).end();
      return;
    }
    const { id, method, params } = JSON.parse(Buffer.concat(await req.toArray()).toString() || "{}");
    if (id === undefined) res.writeHead(202).end();
    else {
      const result = answerMcp({ method, params });
      const content = JSON.stringify({ jsonrpc: "2.0", id, result });
      res.writeHead(200, { "content-type": "application/json" }).end(content);
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => void server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  const headers = { Authorization: "Bearer ${env:SHOP_TOKEN}" };
  const mcpServers = { shop: { type: "http", url, headers }, closed: { type: "http", url } };
  const calls = [{ name: "shop-stock", args: { item: "apples" } }];
  await restartWith({ words: ["Yes"], calls }, { mcpServers });

  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Do we have apples?", model: FIRST });
  const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "once" });
  const { brokenServers } = await watchUntil(id, (s) => !s.running);
  expect(JSON.stringify(azure.requests.at(-1)!.body.input)).toContain("3 apples");
  expect(brokenServers).toEqual({ closed: { code: "mcp-needs-sign-in" } });
});

test("loads MCP tools only when they are needed", { tags: ["TOKEN-3"] }, async () => {
  const mcpServers = {
    shop: {
      command: process.execPath,
      args: [join(import.meta.dirname, "fake-mcp.mjs")],
      env: { OTHERS: "40" },
    },
  };
  const calls = [
    { name: "tool_search_tool", args: { pattern: "stock", query: "stock" } },
    { name: "shop-stock", args: { item: "apples" } },
  ];
  await restartWith({ words: ["Yes"], calls }, { mcpServers });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Do we have apples?", model: FIRST });
  const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "once" });
  await watchUntil(id, (s) => !s.running);

  const names = (index: number) =>
    (azure.requests[index]!.body as unknown as { tools: { name: string }[] }).tools.map(({ name }) => name);
  expect(names(0)).not.toContain("shop-stock");
  expect(names(1)).toContain("shop-stock");
  expect(names(1)).not.toContain("shop-other1");
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("3 apples");
});

test("writes long results of MCP tools to a file instead of sending them", { tags: ["TOKEN-4"] }, async () => {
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
  await post(`/api/chats/${id}/messages`, { text: "Do we have apples?", model: FIRST });
  const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "once" });
  await watchUntil(id, (s) => !s.running);

  const last = JSON.stringify(azure.requests.at(-1)!.body);
  expect(last.length).toBeLessThan(22_000);
  const folder = WITH_CLAUDE ? "claude/sdk/projects/*/*/tool-results" : "results";
  const [result] = globSync(`${folder}/*`, { cwd: home });
  expect(last).toContain(basename(result!));
  expect(readFileSync(join(home, result!), "utf8")).toContain("3 apples (Main Street)");
});

test("counts tokens and keeps the total after a restart", { tags: ["TOKEN-5"] }, async () => {
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "First", model: FIRST });
  const usage = { input: 100, cached: 80, output: 5, credits: 0, models: [FIRST_NAME] };
  expect((await watchUntil(id, (s) => !s.running)).usage).toMatchObject(usage);

  await restartWith({ words: ["Yes"] });
  await post(`/api/chats/${id}/messages`, { text: "Second", model: SECOND });
  const { usage: total } = await watchUntil(id, (s) => !s.running && s.messages.length === 4);
  expect(total).toMatchObject({
    input: 200,
    cached: 160,
    output: 10,
    credits: 0,
    models: [FIRST_NAME, SECOND_NAME],
  });
});

test("closes unused conversations, which can still be continued", { tags: ["CHAT-4"] }, async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  try {
    await restartWith({ words: ["Yes"] });
    const id = await createChat();
    await post(`/api/chats/${id}/messages`, { text: "First", model: FIRST });
    await watchUntil(id, (s) => !s.running);
    const closed = vi.spyOn(Chat.prototype, "close");
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());

    await post(`/api/chats/${id}/messages`, { text: "Second", model: FIRST });
    expect((await watchUntil(id, (s) => !s.running)).messages).toHaveLength(4);
  } finally {
    vi.useRealTimers();
  }
});

test.skipIf(WITH_CLAUDE)("lists Azure models first", { tags: ["CONF-1"] }, async () => {
  const { options } = await (await app.request(`${ORIGIN}/api/models`)).json();
  expect(options.slice(0, 2)).toMatchObject([
    { id: FIRST, name: "gpt-5", provider: "azure" },
    { id: SECOND, name: "gpt-4.1", provider: "azure" },
  ]);
});

test("refuses requests from other websites", { tags: ["SAFE-8"] }, async () => {
  const fromOtherSite = await post("/api/chats", { model: FIRST }, { origin: "https://evil.example" });
  const rebound = await app.request("http://evil.example:4321/api/models");
  expect([fromOtherSite.status, rebound.status]).toEqual([403, 403]);
});

test("answers 404 for a conversation that doesn't exist", { tags: ["SAFE-11"] }, async () => {
  expect((await app.request(`${ORIGIN}/api/chats/unknown/events`)).status).toBe(404);
});

test("when the model fails, the reason is shown and the conversation goes on", { tags: ["CHAT-5"] }, async () => {
  await restartWith({ words: ["ok"], refuse: "first try" });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "first try", model: FIRST });
  expect((await watchUntil(id, (s) => !s.running && s.error !== null)).error).toContain("out of order");

  await restartWith({ words: ["ok"] });
  await post(`/api/chats/${id}/messages`, { text: "second try", model: FIRST });
  const { messages, error } = await watchUntil(id, (s) => !s.running && s.messages.at(-1)?.role === "assistant");
  expect(messages.at(-1)!.text).toBe("ok");
  expect(error).toBeNull();
});

test("a model that is gone is named as the reason, and another one goes on", { tags: ["CHAT-5"] }, async () => {
  const id = await createChat();
  const model = WITH_CLAUDE ? "claude/gone" : "azure/gone";
  const response = await post(`/api/chats/${id}/messages`, { text: "Hello", model });
  // Whether a model of Claude exists turns out only when it is asked.
  expect(response.ok).toBe(WITH_CLAUDE);
  expect((await watchUntil(id, (s) => !s.running && s.error !== null)).error).toContain("gone");
  await post(`/api/chats/${id}/messages`, { text: "Hello", model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.at(-1)?.text === "Certainly");
});

test("the user's own instructions reach tsukibito and the experts", { tags: ["CHAT-6"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["ok"] }, { instructions: "Always answer in rhyme." });
  for (const options of [{}, { expert: "stock" }]) {
    const id = await createChat(options);
    await post(`/api/chats/${id}/messages`, { text: "Hello", model: FIRST });
    await watchUntil(id, (s) => !s.running && s.messages.length === 2);
    expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("Always answer in rhyme.");
  }
});

test("knows the kinds of images by their content", { tags: ["FILE-1"] }, () => {
  const kind = (...bytes: (string | number)[]) => {
    const data = Buffer.concat(
      bytes.map((part) => (typeof part === "string" ? Buffer.from(part) : Buffer.from([part]))),
    );
    return toUpload({ name: "a", data: data.toString("base64") }).mimeType;
  };
  expect(kind(0xff, 0xd8, 0xff, 0xe0)).toBe("image/jpeg");
  expect(kind("GIF89a")).toBe("image/gif");
  expect(kind("RIFF", 1, 0, 0, 0, "WEBPVP8 ")).toBe("image/webp");
  expect(kind("RIFF as text")).toBe("text/plain");
});

test.skipIf(WITH_CLAUDE)("speaks to Azure OpenAI the way the settings say", { tags: ["CONF-17"] }, async () => {
  const asked = async (more: object) => {
    const azureSettings = { baseUrl: azure.url, models: [{ id: "gpt-5" }], ...more };
    await host.stop();
    await start({ azure: azureSettings });
    const id = await createChat();
    await post(`/api/chats/${id}/messages`, { text: "Hello", model: FIRST });
    await expect.poll(() => azure.requests.length).toBeGreaterThan(0);
    await post(`/api/chats/${id}/stop`, {});
    return azure.requests.splice(0)[0]!.path;
  };
  expect(await asked({})).toMatch(/\/responses/);
  const older = await asked({ wireApi: "completions", apiVersion: "2025-01-01" });
  expect(older).toMatch(/\/chat\/completions\?api-version=2025-01-01$/);
});

test("a file that is too large is refused with the reason", { tags: ["FILE-2"] }, async () => {
  const id = await createChat();
  const contents = { "long.txt": "a".repeat(10 * 1024 * 1024 + 1), "big.pdf": "%PDF-".padEnd(10 * 1024 * 1024 + 1) };
  for (const [name, content] of Object.entries(contents)) {
    const files = [{ name, data: Buffer.from(content).toString("base64") }];
    const response = await post(`/api/chats/${id}/messages`, { text: "Read", model: FIRST, files });
    expect(response.status).toBe(400);
    expect((await response.json()).error.detail).toBe(name);
  }
  expect(azure.requests).toHaveLength(0);
});
