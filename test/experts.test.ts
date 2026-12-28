import { existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { expect, test, vi } from "vitest";
import type { ChatState, ChatSummary, Expert } from "../shared/chat.ts";
import type { Note } from "../shared/notes.ts";
import { write } from "./folders.ts";
import { app, azure, changeSetting, createChat, FIRST, get, home, ORIGIN, post, restartWith, settle, watchUntil } from "./harness.ts";

const MANAGER = JSON.stringify(`You are "tsukibito"`).slice(1, -1);
const EXPERT = JSON.stringify(`You are "Stock keeper"`).slice(1, -1);

function writeExpert(path: string, content: string) {
  const target = join(home, "experts", path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function addStockExpert(settings = "") {
  writeExpert(
    "stock/EXPERT.md",
    `---\nname: Stock keeper\ndescription: Checks the stock\n${settings}---\n\nThere are two warehouses.\n`,
  );
  writeExpert("stock/knowledge/index.md", "- [Apples](apple.md): how to count them\n");
  writeExpert("stock/knowledge/apple.md", "Count apples by the box\n");
}

async function requests(query = ""): Promise<ChatSummary[]> {
  const chats = await get<ChatSummary[]>(`/api/chats?${new URLSearchParams({ q: query })}`);
  return chats.filter(({ request }) => request);
}

/** Waits until a request in the list matches. */
async function requestThat(matches: (chat: ChatSummary) => boolean): Promise<ChatSummary> {
  for (;;) {
    const found = (await requests()).find(matches);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** What the tools returned to the model in the latest conversation */
function toolResults(): string[] {
  const input = azure.requests.at(-1)!.body.input as { type?: string; output?: string }[];
  return input.filter(({ type }) => type === "function_call_output").map(({ output }) => output!);
}

const sentTo = (who: string) => azure.requests.filter(({ body }) => JSON.stringify(body).includes(who));

test("lets tsukibito ask an expert, who uses its knowledge and adds to it", { tags: ["EXPERT-3", "REQ-1", "REQ-3", "KNOW-1", "SAFE-7"] }, async () => {
  addStockExpert();
  const path = (name: string) => join(home, "experts", "stock", "knowledge", name);
  await restartWith({
    words: ["Three ", "boxes"],
    calls: [
      { by: MANAGER, name: "ask_expert", args: { expert: "stock", title: "Apple count", message: "How many apples?" } },
      { by: EXPERT, name: "view", args: { path: path("apple.md") } },
      { by: EXPERT, name: "create", args: { path: path("pear.md"), file_text: "Count pears by the bag\n" } },
      { by: EXPERT, name: "finish_request", args: { conclusion: "Three boxes of apples" } },
    ],
  });

  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Count the apples", model: FIRST });

  // The question comes up in the conversation with the expert. It is also part of the list, so
  // that it can be answered from the conversation that asked.
  const asking = await requestThat(({ request }) => request!.state === "waiting");
  expect(asking).toMatchObject({
    title: "Apple count",
    request: { expert: "stock", askedBy: { chatId: id }, approvals: [{ content: "Count pears by the bag\n" }] },
  });
  expect(existsSync(path("pear.md"))).toBe(false);
  await post(`/api/chats/${asking.id}/approvals/${asking.request!.approvals[0]!.id}`, { decision: "once" });

  await settle();
  const { messages, queue } = await watchUntil(id, () => true);
  expect(messages.map(({ role, text }) => [role, text])).toEqual([
    ["user", "Count the apples"],
    ["request", "Apple count"],
    ["assistant", "Three boxes"],
  ]);
  const results = [{ id: asking.id, title: "Apple count", state: "done", text: "Three boxes" }];
  expect(queue).toMatchObject([{ role: "report", results }]);
  expect(messages[1]!.id).toBe(asking.request!.askedBy!.callId);
  // On Windows the SDK writes new files with CRLF.
  expect(readFileSync(path("pear.md"), "utf8").trimEnd()).toBe("Count pears by the bag");
  expect((await requests("three count"))[0]).toMatchObject({
    id: asking.id,
    request: { state: "done", conclusion: "Three boxes of apples", approvals: [] },
  });

  const first = JSON.stringify(sentTo(EXPERT)[0]!.body);
  expect(first).toContain("There are two warehouses");
  expect(first).toContain("[Apples](apple.md)");
  expect(JSON.stringify(sentTo(EXPERT)[1]!.body)).toContain("Count apples by the box");

  await post(`/api/chats/${id}/messages`, { text: "Thanks", model: FIRST });
  const after = await watchUntil(id, (s) => !s.running && s.messages.length === 5);
  expect(after.messages[3]).toMatchObject({ role: "user", text: "Thanks", results });
  expect(after.queue).toEqual([]);
  expect(JSON.stringify(sentTo(MANAGER).at(-1)!.body)).toContain('state=\\\"done\\\"');
});

test("gives an expert the beginning of a long index, and has it make room in time", { tags: ["KNOW-1", "KNOW-5", "TOKEN-6"] }, async () => {
  addStockExpert();
  const talk = async () => {
    const id = await createChat({ expert: "stock" });
    await post(`/api/chats/${id}/messages`, { text: "Count", model: FIRST });
    await watchUntil(id, (s) => !s.running && s.messages.length === 2);
    return JSON.stringify(azure.requests.at(-1)!.body);
  };
  const lines = Array.from({ length: 300 }, (_, i) => `- [shelf ${i}](${i}.md): what is on shelf ${i}`);
  const room = "make room first";
  // About 5,900 and 7,000 characters
  for (const [count, isFull] of [[140, false], [165, true]] as const) {
    writeExpert("stock/knowledge/index.md", lines.slice(0, count).join("\n"));
    const whole = await talk();
    expect(whole).toContain(lines[count - 1]);
    expect(whole).not.toContain("left out here");
    expect(whole.includes(room)).toBe(isFull);
  }

  writeExpert("stock/knowledge/index.md", lines.join("\n"));
  const sent = await talk();
  expect(sent).toContain(room);
  const named = lines.filter((line) => sent.includes(line));
  expect(named).toEqual(lines.slice(0, named.length));
  expect(named.join("\n").length).toBeGreaterThan(7500);
  expect(named.join("\n").length).toBeLessThanOrEqual(8000);
  expect(sent).toContain(`left out here because the index is long: ${300 - named.length}.`);

  // One line can be too long, too.
  writeExpert("stock/knowledge/index.md", "x".repeat(9000));
  expect(await talk()).toMatch(/[^x]x{8000}\\n.*index is long: 1\./);
});

test("an expert knows its folder, and can write its first knowledge and a new skill", { tags: ["KNOW-6", "SAFE-7"] }, async () => {
  writeExpert("stock/EXPERT.md", "---\nname: Stock keeper\ndescription: Checks the stock\n---\n");
  const folder = join(home, "experts", "stock");
  const files = ["knowledge/index.md", "skills/count/SKILL.md"].map((file) => join(folder, file));
  const outside = join(home, "experts", "orders", "note.md");
  const create = (path: string) => ({ name: "create", args: { path, file_text: "Count by the box" } });
  await restartWith({ words: ["Noted"], calls: [...files, outside].map(create) });
  const id = await createChat({ expert: "stock" });
  await post(`/api/chats/${id}/messages`, { text: "Note it", model: FIRST });
  for (const file of files) {
    const isAsked = ({ approvals: [asked] }: ChatState) => asked?.kind === "write" && file.endsWith(asked.files[0]!);
    const { approvals } = await watchUntil(id, isAsked);
    expect(existsSync(file)).toBe(false);
    await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "once" });
  }
  await watchUntil(id, (s) => !s.running);
  for (const file of files) expect(readFileSync(file, "utf8")).toContain("Count by the box");
  expect(existsSync(dirname(outside))).toBe(false);
  expect(JSON.stringify(azure.requests[0]!.body)).toContain(JSON.stringify(`Your folder is ${folder},`).slice(1, -1));
});

test("lets tsukibito look into the knowledge of all experts, but not outside of it", { tags: ["KNOW-3", "SAFE-5"] }, async () => {
  addStockExpert();
  writeExpert("orders/EXPERT.md", "---\nname: Buyer\ndescription: Orders fruit\n---\n");
  writeExpert("orders/knowledge/suppliers/north.md", "# North farm\n\nSends apples and pears on Monday\n");
  writeExpert("empty/EXPERT.md", "---\nname: Beginner\ndescription: Knows nothing yet\n---\n");
  writeExpert("broken/knowledge/apple.md", "Apples and pears of an expert without a profile\n");
  writeFileSync(join(home, "secret.md"), "Hidden apples and pears\n");
  symlinkSync(home, join(home, "experts", "stock", "knowledge", "link"), "junction");
  const find = (words: string) => ({ name: "find_knowledge", args: { words } });
  const read = (file: string) => ({ name: "read_knowledge", args: { expert: "orders", file } });
  await restartWith({
    words: ["On Monday"],
    calls: [
      find("APPLES pears autumn"),
      find("apple"),
      find("bananas"),
      read("suppliers/north.md"),
      read("../EXPERT.md"),
      { name: "read_knowledge", args: { expert: "stock", file: "link/secret.md" } },
    ],
  });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Who sends pears?", model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.length === 2);

  const [best, all, none, file, ...outside] = toolResults();
  const north = { expert: "orders", file: "suppliers/north.md", lines: ["Sends apples and pears on Monday"] };
  expect(JSON.parse(best!)).toEqual([north]);
  expect(JSON.parse(all!)).toEqual([
    north,
    { expert: "stock", file: "apple.md", lines: ["Count apples by the box"] },
    { expert: "stock", file: "index.md", lines: ["- [Apples](apple.md): how to count them"] },
  ]);
  expect(none).toBe("Nothing found");
  expect(file).toContain("# North farm");
  expect(outside).toEqual(Array(2).fill("Failed: Only files in the knowledge folder can be read"));
});

test("lets tsukibito find its own past conversations, but an expert only its own requests", { tags: ["REQ-4"] }, async () => {
  addStockExpert();
  await restartWith({ words: ["Two ", "euros"] });
  const own = await createChat();
  await post(`/api/chats/${own}/messages`, { text: "What do lemons cost?", model: FIRST });
  await watchUntil(own, (s) => !s.running && s.messages.length === 2);

  const calls = [
    { name: "find_requests", args: { words: "lemons euros" } },
    { name: "read_request", args: { id: own } },
    { name: "read_request", args: { id: "unknown" } },
  ];
  await restartWith({ words: ["Two euros"], calls });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Lemons again", model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.length === 2);
  const [found, text, unknown] = toolResults();
  expect(JSON.parse(found!)).toEqual([
    expect.objectContaining({ id: own, title: "What do lemons cost?" }),
  ]);
  expect(text).toBe("[request]\nWhat do lemons cost?\n\n[reply]\nTwo euros");
  expect(unknown).toMatch(/^Failed: /);

  await restartWith({ words: ["No"], calls });
  const direct = await createChat({ expert: "stock" });
  await post(`/api/chats/${direct}/messages`, { text: "Lemons again", model: FIRST });
  await watchUntil(direct, (s) => !s.running && s.messages.length === 2);
  expect(toolResults()).toEqual([
    "Nothing found",
    "Failed: No such request",
    "Failed: No such request",
  ]);
});

test("talks to an expert directly, also after a restart, and can be marked as done", { tags: ["EXPERT-8", "REQ-2"] }, async () => {
  addStockExpert();
  const id = await createChat({ expert: "stock" });
  await post(`/api/chats/${id}/messages`, { text: "Do we have pears?", model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.length === 2);
  expect(sentTo(EXPERT)).toHaveLength(1);
  expect(await requests()).toMatchObject([{ title: "Do we have pears?", request: { state: "waiting" } }]);

  await restartWith({ words: ["Yes"] });
  await post(`/api/chats/${id}/finish`, {});
  expect(await requests()).toMatchObject([{ request: { state: "done" } }]);

  await post(`/api/chats/${id}/messages`, { text: "One more thing", model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.length === 4);
  expect(sentTo(EXPERT)).toHaveLength(1);
  expect(await requests()).toMatchObject([{ request: { state: "waiting" } }]);
});

test("shows what an edit changes and doesn't ask again once allowed", { tags: ["SAFE-7"] }, async () => {
  addStockExpert();
  const path = join(home, "experts", "stock", "knowledge", "apple.md");
  const edit = (old_str: string, new_str: string) => ({ name: "edit", args: { path, old_str, new_str } });
  await restartWith({ words: ["Yes"], calls: [edit("box", "bag"), edit("bag", "piece")] });
  const id = await createChat({ expert: "stock" });
  await post(`/api/chats/${id}/messages`, { text: "Fix it", model: FIRST });
  const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
  expect(approvals).toMatchObject([
    {
      kind: "write",
      files: [join("knowledge", "apple.md")],
      content: expect.stringMatching(/^@@.*\n-Count apples by the box\n\+Count apples by the bag/),
    },
  ]);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "session" });
  await watchUntil(id, (s) => !s.running);
  expect(readFileSync(path, "utf8")).toBe("Count apples by the piece\n");
});

// Claude names files by their real path, whatever path to the folder it was given.
test("names a file by its place in the expert's folder, also behind a link", { tags: ["SAFE-7"] }, async () => {
  addStockExpert();
  const expertsDirectory = join(home, "linked");
  symlinkSync(join(home, "experts"), expertsDirectory, "junction");
  const knowledge = join(realpathSync.native(home), "experts", "stock", "knowledge");
  const create = (name: string) => ({
    name: "create",
    args: { path: join(knowledge, name), file_text: "Count pears one by one" },
  });
  await restartWith({ words: ["Yes"], calls: [create("pear.md")] }, { expertsDirectory });
  const id = await createChat({ expert: "stock" });
  await post(`/api/chats/${id}/messages`, { text: "Note it", model: FIRST });
  const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
  expect(approvals).toMatchObject([{ kind: "write", files: [join("knowledge", "pear.md")] }]);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "once" });
  await watchUntil(id, (s) => !s.running);
  expect(readFileSync(join(knowledge, "pear.md"), "utf8")).toContain("Count pears one by one");
});

test("keeps an expert inside the folders it may use", { tags: ["SAFE-6", "SAFE-7"] }, async () => {
  addStockExpert("folders: [../../shared, vault]\n");
  mkdirSync(join(home, "shared"));
  writeFileSync(join(home, "shared", "memo.txt"), "shared memo");
  writeFileSync(join(home, "secret.txt"), "hidden content");
  // A link that looks inside but points outside. A junction needs no extra rights on Windows.
  symlinkSync(home, join(home, "experts", "stock", "knowledge", "link"), "junction");
  const expert = join(home, "experts", "stock");
  const folders = { "../../shared": join(home, "shared") };
  const calls = {
    words: ["Yes"],
    calls: [
      { name: "view", args: { path: join(home, "shared", "memo.txt") } },
      { name: "view", args: { path: join(home, "secret.txt") } },
      { name: "view", args: { path: join(expert, "knowledge", "link", "secret.txt") } },
      { name: "create", args: { path: join(expert, "knowledge", "link", "new.txt"), file_text: "x" } },
      { name: "create", args: { path: join(home, "shared", "new.txt"), file_text: "x" } },
      { name: "edit", args: { path: join(expert, "EXPERT.md"), old_str: "Checks the stock", new_str: "x" } },
    ],
  };
  await restartWith(calls, { experts: { stock: { folders } } });
  const id = await createChat({ expert: "stock" });
  await post(`/api/chats/${id}/messages`, { text: "Read", model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.length === 2);

  const last = JSON.stringify(azure.requests.at(-1)!.body);
  expect(last).toContain("shared memo");
  expect(last).not.toContain("hidden content");
  expect(existsSync(join(home, "shared", "new.txt"))).toBe(false);
  expect(existsSync(join(home, "new.txt"))).toBe(false);
  expect(readFileSync(join(expert, "EXPERT.md"), "utf8")).toContain("Checks the stock");
});

test("an expert reads a folder only after the user has allowed it", { tags: ["SAFE-6", "EXPERT-13", "EXPERT-14"] }, async () => {
  const memo = write("shared/memo.txt", "shared memo");
  const shared = join(home, "shared");
  addStockExpert(`folders: [${shared}, pricer]\n`);
  const profile = join(home, "experts", "stock", "EXPERT.md");
  const before = readFileSync(profile, "utf8");
  const calls = ["Morning", "Evening"].map((by) => ({ name: "view", args: { path: memo }, by }));
  await restartWith({ words: ["Yes"], calls });
  const id = await createChat({ expert: "stock" });
  const folders = async () => (await get<Expert[]>("/api/experts"))[0]!.folders;
  const allow = (name: string, path: string) =>
    changeSetting(["experts", "stock", "folders", name], path);
  const ask = async (text: string, count: number) => {
    await post(`/api/chats/${id}/messages`, { text, model: FIRST });
    await watchUntil(id, (s) => !s.running && s.messages.length === count);
    return JSON.stringify(azure.requests.at(-1)!.body);
  };

  expect(await folders()).toEqual([
    { name: shared, path: null, suggestion: shared },
    { name: "pricer", path: null, suggestion: null },
  ]);
  const refused = await ask("Morning", 2);
  expect(refused).toContain("those that the user has allowed");
  expect(refused).not.toContain("shared memo");

  // The same conversation goes on with what is allowed now.
  await allow(shared, shared);
  expect(await folders()).toMatchObject([{ path: shared, suggestion: null }, { path: null }]);
  expect(await ask("Evening", 4)).toContain("shared memo");

  // Another expert that names the same folder has to be allowed on its own.
  writeExpert("sales/EXPERT.md", "---\nname: Sales\ndescription: Sells\nfolders: [pricer]\n---\n");
  await allow("pricer", "~/pricer");
  expect((await get<Expert[]>("/api/experts"))[0]).toMatchObject({
    id: "sales",
    folders: [{ name: "pricer", path: null, suggestion: join(homedir(), "pricer") }],
  });
  expect(readFileSync(profile, "utf8")).toBe(before);
});

test("creates an expert drafted by tsukibito only if the user agrees", { tags: ["EXPERT-1", "EXPERT-10", "EXPERT-13"] }, async () => {
  const draft = {
    id: "stock",
    name: "Stock keeper",
    description: "Checks the stock",
    instructions: "There are two warehouses.",
    skills: [{ name: "count", description: "When counting", body: "Count the boxes" }],
    knowledge: [{ name: "index", body: "- Nothing yet" }],
    folders: [{ name: "count", path: "~/count" }],
  };
  const save = { name: "save_expert", args: draft };
  await restartWith({ words: ["Yes"], calls: [save, save, save] });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Create a stock keeper", model: FIRST });

  const refused = await watchUntil(id, (s) => s.approvals.length > 0);
  expect(refused.approvals).toMatchObject([
    { kind: "expert", content: expect.stringMatching(/■ skills\/count\/SKILL\.md\n[^]*■ config\.json\ncount: ~\/count\n/) },
  ]);
  await post(`/api/chats/${id}/approvals/${refused.approvals[0]!.id}`, { decision: "deny" });
  const again = await watchUntil(
    id,
    (s) => s.approvals.length > 0 && s.approvals[0]!.id !== refused.approvals[0]!.id,
  );
  expect(await get("/api/experts")).toEqual([]);
  // The SDK lists a new conversation a little later.
  await vi.waitFor(async () =>
    expect(await get("/api/chats")).toMatchObject([{ id, questions: [{ kind: "expert" }] }]),
  );
  await post(`/api/chats/${id}/approvals/${again.approvals[0]!.id}`, { decision: "once" });

  await watchUntil(id, (s) => !s.running);
  expect(await get("/api/chats")).not.toMatchObject([{ questions: expect.anything() }]);
  expect(await get("/api/experts")).toMatchObject([{ id: "stock", name: "Stock keeper", problem: null }]);
  const profile = readFileSync(join(home, "experts", "stock", "EXPERT.md"), "utf8");
  expect(profile).toContain("folders:\n  - count\n");
  expect(profile).not.toContain("~/count");
  expect(await get("/api/experts")).toMatchObject([{ folders: [{ path: join(homedir(), "count") }] }]);
  // The third call fails without a question, because the expert exists.
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("There is already an expert");

  // The new expert is available at once.
  const direct = await createChat({ expert: "stock" });
  await post(`/api/chats/${direct}/messages`, { text: "Please", model: FIRST });
  await watchUntil(direct, (s) => !s.running && s.messages.length === 2);
  expect(JSON.stringify(sentTo(EXPERT)[0]!.body)).toContain("When counting");
});

test("shows the user what an expert knows, but nothing else from its folder", { tags: ["KNOW-4"] }, async () => {
  addStockExpert();
  writeExpert("stock/skills/count/SKILL.md", "---\nname: count\n---\n\n# Count the stock\n\n1. Start\n");
  writeExpert("stock/knowledge/shelves/high.md", "# High shelves #\n\nUse the ladder\n");
  writeExpert("stock/skills/count/notes.md", "# Not a skill\n");
  writeFileSync(join(home, "secret.md"), "# Secret\n");
  symlinkSync(home, join(home, "experts", "stock", "knowledge", "link"), "junction");
  // Windows lets only administrators make links to files.
  if (process.platform !== "win32") {
    symlinkSync(join(home, "secret.md"), join(home, "experts", "stock", "knowledge", "secret.md"));
  }
  await restartWith({ words: ["Yes"] });

  const notes = await get<Note[]>("/api/experts/stock/notes");
  expect(notes.map(({ file, kind, title }) => [file, kind, title])).toEqual([
    ["knowledge/apple.md", "knowledge", "apple"],
    ["knowledge/index.md", "knowledge", "index"],
    ["knowledge/shelves/high.md", "knowledge", "High shelves"],
    ["skills/count/SKILL.md", "skills", "Count the stock"],
  ]);
  const read = (file: string) =>
    app.request(`${ORIGIN}/api/experts/stock/note?${new URLSearchParams({ file })}`);
  expect(await (await read("skills/count/SKILL.md")).text()).toBe("\n# Count the stock\n\n1. Start\n");
  for (const file of ["EXPERT.md", "knowledge/../EXPERT.md", "knowledge/link/secret.md"]) {
    expect((await read(file)).status).toBe(404);
  }
});

test("gives each expert a face of its own and never changes it", { tags: ["EXPERT-11"] }, async () => {
  const profile = "---\nname: Someone\ndescription: Something\n---\n";
  const faces = async () => {
    const experts = await get<Expert[]>("/api/experts");
    return Object.fromEntries(experts.map(({ id, face }) => [id, face]));
  };
  const add = (ids: string[]) => ids.forEach((id) => writeExpert(`${id}/EXPERT.md`, profile));

  add(["m", "n", "o", "p"]);
  const first = await faces();
  add(["a", "b", "c", "d"]);
  const all = await faces();
  expect(all).toMatchObject(first);
  expect(Object.values(all).toSorted()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);

  await restartWith({ words: ["Yes"] });
  add(["e"]);
  expect(await faces()).toMatchObject(all);
});

test("lists experts that can't be read, with the reason", { tags: ["EXPERT-2"] }, async () => {
  writeExpert("empty/memo.txt", "");
  writeExpert("typo/EXPERT.md", "---\nname: Typo\n---\n");
  writeExpert("plain/EXPERT.md", "# An expert\n");
  writeExpert("server/EXPERT.md", "---\nname: Server\ndescription: x\nmcpServers: [nothing]\n---\n");
  expect(await get<Expert[]>("/api/experts")).toMatchObject([
    { id: "empty", problem: { code: "expert-profile-missing" } },
    { id: "plain", problem: { code: "expert-settings-missing" } },
    { id: "server", problem: { code: "mcp-server-unknown", detail: "nothing" } },
    {
      id: "typo",
      problem: { code: "expert-profile-invalid", detail: expect.stringContaining("description") },
    },
  ]);
});
