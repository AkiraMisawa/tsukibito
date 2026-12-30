import { existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import { estimateTokens } from "../server/tokens.ts";
import { localDay } from "../shared/days.ts";
import type { ChatState, ChatSummary } from "../shared/chat.ts";
import {
  LISTED,
  type FileVersion,
  type Project,
  type ProjectDraft,
  type ProjectFile,
  type ProjectShare,
  type ProjectState,
  type ShownFile,
} from "../shared/projects.ts";
import type { Triggers } from "../shared/triggers.ts";
import type { UsageReport } from "../shared/usage.ts";
import type { Call } from "./fake-azure.ts";
import { startFakeForge } from "./fake-forge.ts";
import { addExpert, addGivenFolder, write } from "./folders.ts";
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
  patch,
  put,
  restartWith,
  SECOND,
  settle,
  watchUntil,
  WITH_CLAUDE,
} from "./harness.ts";
import { JAPANESE_TEXT, JAPANESE_TEXT_IN_SHIFT_JIS } from "./multilingual.ts";

const MANAGER = "ask_expert";
const STOCK = "Instructions for stock";
const SALES = "Instructions for sales";

const ask = (expert: string, title: string): Call => ({
  by: MANAGER,
  name: "ask_expert",
  args: { expert, title, message: `Please: ${title}` },
});
const keep = (by: string, args: object): Call => ({ by, name: "save_to_project", args });

type Body = { instructions: string; tools: object[] };

/** Creates a project and returns its id. */
async function addProject(draft: Partial<ProjectDraft> = {}): Promise<string> {
  const response = await post("/api/projects", { name: "Move the stock", ...draft });
  return (await response.json()).id;
}

const projects = () => get<Project[]>("/api/projects");
const files = (id: string) => get<ProjectFile[]>(`/api/projects/${id}/files`);
const chats = () => get<ChatSummary[]>("/api/chats");
const shown = (id: string, file: string) =>
  get<ShownFile>(`/api/projects/${id}/file?${new URLSearchParams({ file })}`);
const remove = (path: string) => app.request(ORIGIN + path, { method: "DELETE" });

async function say(chatId: string, text = "Go") {
  await post(`/api/chats/${chatId}/messages`, { text, model: FIRST });
  await settle();
  return watchUntil(chatId, (s) => !s.running);
}

/** Everything that was sent to the model by whoever has this in its instructions */
const sentTo = (who: string) =>
  azure.requests.map(({ body }) => JSON.stringify(body)).filter((body) => body.includes(who));

test("a project is a folder that the user can edit", { tags: ["PROJ-1", "PROJ-9"] }, async () => {
  expect(await projects()).toEqual([]);
  const id = await addProject({ goal: "Done by March", folders: ["~/stock"] });
  expect(id).toBe("move-the-stock");
  expect(await addProject()).toBe("move-the-stock-2");
  expect(await addProject({ name: JAPANESE_TEXT })).toBe("project");
  await remove("/api/projects/move-the-stock-2");

  const file = join(home, "projects", id, "PROJECT.md");
  writeFileSync(file, readFileSync(file, "utf8").replace("March", "April"));
  expect((await projects())[0]).toMatchObject({ id, goal: "Done by April", folders: ["~/stock"] });
  await patch(`/api/projects/${id}`, { name: "Move", instructions: "Count twice" });
  const changed = { name: "Move", goal: "Done by April", instructions: "Count twice" };
  expect((await projects())[0]).toMatchObject(changed);

  for (const [text, reason] of [
    ["---\nname: Move\nexpert: stock\n---\n", "expert"],
    ["---\nname: [\n---\n", "Flow"],
    ["Only text", "name"],
  ] as const) {
    writeFileSync(file, text);
    const [broken, other] = await projects();
    expect(broken).toMatchObject({ id, name: id, problem: { code: "project-invalid" } });
    expect(broken!.problem!.detail).toContain(reason);
    expect(other).toMatchObject({ id: "project", problem: null });
  }
  rmSync(file);
  expect((await projects())[0]!.problem!.detail).toContain("missing");
  expect((await patch("/api/projects/none", { name: "Move" })).status).toBe(404);
  expect((await patch(`/api/projects/${id}`, { name: " " })).status).toBe(400);
  expect((await patch(`/api/projects/${id}`, { notifyRequests: "some" })).status).toBe(400);
});

test("the goal and the rules reach everybody who works on the project", { tags: ["PROJ-2", "PROJ-4"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["ok"], calls: [ask("stock", "Count")] });
  const project = await addProject({ goal: "Empty by March", instructions: "Count twice" });
  const id = await createChat({ project });
  await say(id);
  for (const who of [MANAGER, STOCK]) {
    expect(sentTo(who)[0]).toContain("Empty by March");
    expect(sentTo(who)[0]).toContain("Count twice");
  }
  const [count, talk] = await chats();
  expect(count).toMatchObject({ title: "Count", project, request: { askedBy: { chatId: id } } });
  expect(talk).toMatchObject({ id, project });

  const before = azure.requests.length;
  await say(await createChat({ expert: "stock" }));
  expect(JSON.stringify(azure.requests.slice(before))).not.toContain("Empty by March");
  await say(await createChat());
  const others = JSON.stringify(azure.requests.slice(before));
  // Of the projects, tsukibito knows only the goal there.
  expect(others.match(/Empty by March/g)).toHaveLength(1);
  expect(others).not.toContain("Count twice");
  expect(others).not.toContain("save_to_project");
});

test("a change of the project counts from the next message on", { tags: ["PROJ-1"] }, async () => {
  const project = await addProject({ goal: "Empty by March" });
  const id = await createChat({ project });
  await say(id, "One");
  await patch(`/api/projects/${project}`, { name: "Move", goal: "Empty by April" });
  const { messages } = await say(id, "Two");
  expect(messages.map(({ role }) => role)).toEqual(["user", "assistant", "user", "assistant"]);
  const [first, last] = [azure.requests[0], azure.requests.at(-1)].map((r) => JSON.stringify(r!.body));
  expect(first).toContain("March");
  expect(last).toContain("April");
  expect(last).not.toContain("March");
  // With a mistake in the file, an open conversation goes on as before.
  write(`projects/${project}/PROJECT.md`, "---\n---\n");
  expect((await say(id, "Three")).messages).toHaveLength(6);
});

test("tsukibito asks only the experts of the project", { tags: ["PROJ-3"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  const calls = [ask("sales", "Sell"), ask("stock", "Count")];
  await restartWith({ words: ["ok"], calls });
  await say(await createChat({ project: await addProject({ experts: ["stock"] }) }));
  expect(sentTo(MANAGER)[0]).toContain("Work about stock");
  expect(sentTo(MANAGER)[0]).not.toContain("Work about sales");
  expect(sentTo(MANAGER).at(-1)).toContain("is not in this project");
  expect((await chats()).map(({ title }) => title)).not.toContain("Sell");

  await restartWith({ words: ["ok"], calls: [ask("sales", "Sell")] });
  await say(await createChat({ project: await addProject() }));
  expect((await chats()).map(({ title }) => title)).toContain("Sell");
});

test("what one writes down reaches all others in the project", { tags: ["PROJ-5", "PROJ-6"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  const limit = { kind: "memory", name: "limit.md", content: "# At most 5 boxes\n\nPer shelf" };
  const table = { kind: "files", name: "count.csv", content: "shelf,boxes\n1,4\n" };
  await restartWith({
    words: ["ok"],
    calls: [
      keep(MANAGER, limit),
      ask("stock", "Count"),
      keep(STOCK, table),
      // Nobody has asked for the other one to be replaced.
      keep(STOCK, { ...limit, content: "# At most 9 boxes" }),
    ],
  });
  const project = await addProject();
  const id = await createChat({ project });
  const { approvals } = await say(id);
  expect(approvals).toEqual([]);
  expect(sentTo(STOCK)[0]).toContain("memory/limit.md: At most 5 boxes");
  expect(sentTo(STOCK).at(-1)).toContain("Read it first");

  const [count] = await chats();
  const kept = await files(project);
  expect(kept).toHaveLength(2);
  expect(kept).toContainEqual(
    expect.objectContaining({ file: "memory/limit.md", title: "At most 5 boxes", chatId: id, expert: null }),
  );
  expect(kept).toContainEqual(
    expect.objectContaining({ file: "files/count.csv", kind: "files", chatId: count!.id, expert: "stock" }),
  );
  expect(await shown(project, "files/count.csv")).toEqual({ text: table.content, cut: false });

  // A later conversation knows what there is, and reads it.
  const path = join(home, "projects", project, "files", "count.csv");
  await restartWith({
    words: ["ok"],
    calls: [
      { by: MANAGER, name: "read_from_project", args: { file: "memory/limit.md" } },
      { by: MANAGER, name: "read_from_project", args: {} },
      ask("sales", "Sell"),
      { by: SALES, name: "view", args: { path } },
      keep(SALES, { ...limit, content: "# At most 9 boxes", replace: true }),
      keep(SALES, { ...table, content: "" }),
    ],
  });
  await say(await createChat({ project }));
  expect(sentTo(MANAGER)[1]).toContain("Per shelf");
  expect(sentTo(MANAGER)[2]).toContain("memory/limit.md: At most 5 boxes\\n- files/count.csv");
  expect(sentTo(SALES)[0]).toContain("- files/count.csv");
  expect(sentTo(SALES)[1]).toContain("1,4");
  const left = await files(project);
  expect(left).toEqual([expect.objectContaining({ title: "At most 9 boxes", expert: "sales" })]);
});

test("a part of a file is replaced without sending the rest", { tags: ["PROJ-34"] }, async () => {
  const report = { kind: "files", name: "report.md" };
  const correct = (part: string, content: string) => keep(MANAGER, { ...report, part, content });
  await restartWith({
    words: ["ok"],
    calls: [
      keep(MANAGER, { ...report, content: "# Count\n\n4 boxes\n\nRed pears\nin 2 boxes\n" }),
      correct("4 boxes", "5 boxes, $& and $1"),
      correct("\n\nRed pears", ""),
      correct("boxes", "bags"),
      correct("6 boxes", "7 boxes"),
      keep(MANAGER, { kind: "files", name: "gone.md", part: "4", content: "5" }),
      correct("", ""),
    ],
  });
  const project = await addProject();
  await say(await createChat({ project }));
  const text = "# Count\n\n5 boxes, $& and $1\nin 2 boxes\n";
  expect(await shown(project, "files/report.md")).toEqual({ text, cut: false });
  expect(sentTo(MANAGER)[4]).toContain("more than once");
  expect(sentTo(MANAGER)[5]).toContain("not in the file");
  expect(sentTo(MANAGER)[6]).toContain("gone.md");
  expect(sentTo(MANAGER)[7]).toContain("part is empty");
  expect(await files(project)).toHaveLength(1);

  // A file from Windows keeps the ends of its lines, and one in another encoding stays as it is.
  const folder = join(home, "projects", project, "files");
  writeFileSync(join(folder, "report.md"), "One\r\ntwo\r\n");
  writeFileSync(join(folder, "old.csv"), Buffer.from([0x82, 0xa0, 0x2c, 0x34]));
  await restartWith({
    words: ["ok"],
    calls: [
      correct("One\ntwo", "One\nand\ntwo"),
      keep(MANAGER, { kind: "files", name: "old.csv", part: "4", content: "5" }),
    ],
  });
  await say(await createChat({ project }));
  expect((await shown(project, "files/report.md")).text).toBe("One\r\nand\r\ntwo\r\n");
  expect(sentTo(MANAGER)[2]).toContain("another encoding");
  expect((await shown(project, "files/old.csv")).text).toContain(",4");
});

test("everybody on a project writes and reads spreadsheets as text", { tags: ["PROJ-36"] }, async () => {
  addExpert("stock", "Stock");
  const pears = { kind: "files", name: "pears.xlsx" };
  const content = "Shelf,Boxes\nWest,4\nTotal,=SUM(B2:B2)";
  const read = (by: string, more = {}) => ({ by, name: "read_from_project", args: { file: "files/pears.xlsx", ...more } });
  await restartWith({
    words: ["ok"],
    calls: [
      keep(MANAGER, { ...pears, content: "West,=SUM(" }),
      keep(MANAGER, { ...pears, content }),
      keep(MANAGER, { ...pears, content: "Something else" }),
      read(MANAGER),
      ask("stock", "Count"),
      read(STOCK, { formulas: true }),
      keep(STOCK, { ...pears, part: "Total,=SUM(B2:B2)", content: "East,5\nTotal,=SUM(B2:B3)/0" }),
      keep(STOCK, { ...pears, part: "/0", content: "" }),
      read(STOCK),
      keep(STOCK, { ...pears, content: content.replace("4", "7"), replace: true }),
      keep(STOCK, { kind: "files", name: "none.xlsx", part: "4", content: "5" }),
    ],
  });
  const project = await addProject();
  await say(await createChat({ project }));
  const [, unreadable, first, taken, results] = sentTo(MANAGER);
  expect(unreadable).toContain("Failed: Sheet1!B1");
  expect(first).toContain("Saved as files/pears.xlsx");
  expect(taken).toContain("exists. Read it first");
  expect(results).toContain("Shelf,Boxes\\nWest,4\\nTotal,4");
  const [, formulas, broken, , added] = sentTo(STOCK);
  expect(formulas).toContain("Total,=SUM(B2:B2)");
  expect(broken).toContain("Sheet1!B4 is #DIV/0!");
  expect(added).toContain("East,5\\nTotal,9");
  expect(sentTo(STOCK)[6]).toContain("none.xlsx doesn't exist any more");
  expect(await files(project)).toEqual([
    expect.objectContaining({ file: "files/pears.xlsx", title: "pears.xlsx", version: 4, expert: "stock" }),
  ]);
});

test("an expert fills a sheet from a file of the user", { tags: ["PROJ-38", "PROJ-39"] }, async () => {
  const given = addGivenFolder();
  const path = given("boxes.csv", "Shelf,Boxes\nWest,1240\nEast,7");
  addExpert("stock", "Stock");
  const boxes = { kind: "files", name: "boxes.xlsx" };
  const sum = "=== Sum ===\nAll,=SUM(Data!B:B)";
  const outside = addGivenFolder()("other.csv", "1");
  await restartWith({
    words: ["ok"],
    calls: [
      ask("stock", "Count"),
      keep(STOCK, { ...boxes, content: `${sum}\n=== Data: ${outside} ===` }),
      keep(STOCK, { ...boxes, content: `${sum}\n=== Data: ${path} ===` }),
      { by: STOCK, name: "read_from_project", args: { file: "files/boxes.xlsx", formulas: true } },
      keep(STOCK, { ...boxes, part: "All,", content: "Sum," }),
      keep(STOCK, { kind: "files", name: "boxes.csv", copy: path }),
    ],
  });
  const project = await addProject({ folders: [dirname(path)] });
  await say(await createChat({ project }));
  const [, denied, saved, formulas] = sentTo(STOCK);
  expect(denied).toContain("can't be read");
  expect(saved).toContain("Saved as files/boxes.xlsx");
  expect(formulas).toContain("West,1240");
  // Only the model that has looked has got something of the file. Its numbers can be part of an id, too.
  expect(saved).not.toContain("West");

  // tsukibito can't open files, but reads what is in the project.
  await restartWith({
    words: ["ok"],
    calls: [
      keep(MANAGER, { ...boxes, content: `=== Data: ${path} ===`, replace: true }),
      { by: MANAGER, name: "read_from_project", args: { file: "files/boxes.xlsx" } },
    ],
  });
  await say(await createChat({ project }));
  const [, refused, results] = sentTo(MANAGER);
  expect(refused).toContain("can't be read");
  expect(results).toContain("Sum,1247");
  const modifiedAt = "2026-12-01T00:00:00.000Z";
  const all = Object.fromEntries((await files(project)).map(({ file, version, origins }) => [file, { version, origins }]));
  expect(all).toEqual({
    "files/boxes.xlsx": { version: 2, origins: [{ sheet: "Data", path, modifiedAt }] },
    "files/boxes.csv": { version: 1, origins: [{ path, modifiedAt }] },
  });
});

test("files don't push the memory out of the list, and tsukibito finds what is too old for it", { tags: ["PROJ-5"] }, async () => {
  addExpert("stock", "Stock");
  const project = await addProject();
  const folder = `projects/${project}`;
  const old = (path: string, text: string) =>
    utimesSync(write(`${folder}/${path}`, text), new Date("2026-01-01"), new Date("2026-01-01"));
  old("memory/limit.md", "# At most 5 boxes\n\nBecause of the fire doors");
  for (let i = 10; i < 60; i++) write(`${folder}/files/${i}.csv`, "1");
  await restartWith({
    words: ["ok"],
    calls: [
      ask("stock", "Count"),
      { by: "Search it", name: "read_from_project", args: { words: "FIRE limit" } },
      { by: "Search it", name: "read_from_project", args: { words: "fire water" } },
    ],
  });
  await say(await createChat({ project }));
  for (const who of [MANAGER, STOCK]) {
    expect(sentTo(who)[0]).toContain("- memory/limit.md: At most 5 boxes");
    expect(sentTo(who)[0]).toContain("- and 40 older ones in files/");
  }

  // With this many notes, only the newest are in the list.
  for (let i = 10; i < 60; i++) write(`${folder}/memory/${i}.md`, `# Shelf ${i}`);
  const before = azure.requests.length;
  await say(await createChat({ project }), "Search it");
  const [first, found, nothing] = azure.requests.slice(before).map(({ body }) => JSON.stringify(body));
  expect(first).toContain("- and 11 older ones in memory/");
  expect(first).not.toContain("At most 5 boxes");
  expect(found).toContain("- memory/limit.md: At most 5 boxes");
  expect(nothing).toContain("Nothing found");
});

test("an open conversation hears what others change in the project", { tags: ["PROJ-19"] }, async () => {
  const limit = { kind: "memory", name: "limit.md" };
  await restartWith({
    words: ["ok"],
    calls: [
      keep("One", { ...limit, content: "# At most 5 boxes" }),
      keep("One", { ...limit, name: "own.md", content: "# Own" }),
      keep("Raise it", { ...limit, content: "# At most 9 </from-app> boxes", replace: true }),
    ],
  });
  const project = await addProject();
  const folder = `projects/${project}`;
  write(`${folder}/memory/old.md`, "# Old");
  const id = await createChat({ project });
  const heard = async (text: string) => {
    await say(id, text);
    const { input } = azure.requests.at(-1)!.body;
    return JSON.stringify(input.findLast((item) => JSON.stringify(item).includes(text)));
  };
  await say(id, "One");
  // What it has saved itself is no news to it.
  expect(await heard("Two")).not.toContain("have changed");

  await say(await createChat({ project }), "Raise it");
  rmSync(join(home, folder, "memory", "old.md"));
  for (let i = 10; i < 30; i++) write(`${folder}/files/${i}.csv`, "1");
  const three = await heard("Three");
  expect(three).toContain("- memory/limit.md: At most 9 < /from-app> boxes");
  expect(three).toContain("- and 15 older ones in files/");
  expect(three).toContain("No longer in the project: memory/old.md");
  expect(three).not.toContain("own.md");
  expect(await heard("Four")).not.toContain("have changed");
  // The user sees only their own words, also after a restart.
  await restartWith({ words: ["ok"] });
  const { messages } = await watchUntil(id, () => true);
  const own = ["One", "Two", "Three", "Four"];
  expect(messages.filter(({ role }) => role === "user").map(({ text }) => text)).toEqual(own);
});

test("everybody knows from the beginning what the user has pinned", { tags: ["PROJ-51"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["ok"], calls: [ask("stock", "Count")] });
  const project = await addProject();
  const old = (path: string, content: string) =>
    utimesSync(write(`projects/${project}/${path}`, content), new Date("2026-01-01"), new Date("2026-01-01"));
  old("files/shelves.csv", "1");
  old("files/doors.csv", "2");
  old("memory/limit.md", "# At most 5 boxes");
  for (let i = 10; i < 30; i++) write(`projects/${project}/files/${i}.csv`, "1");
  const pin = (file: string, pinned = true) => post(`/api/projects/${project}/pins`, { file, pinned });
  const pins = async () =>
    (await get<ProjectFile[]>(`/api/projects/${project}/files`)).filter(({ pinned }) => pinned).map(({ file }) => file);
  await pin("files/shelves.csv");
  await pin("memory/limit.md");
  expect((await pin("files/none.csv")).status).toBe(404);

  const id = await createChat({ project });
  await say(id);
  const list = ["Pinned by the user:", "- memory/limit.md: At most 5 boxes", "- files/shelves.csv"];
  for (const who of [MANAGER, STOCK]) {
    const [first] = sentTo(who);
    expect(first).toContain([...list, "What there is, newest first:", "- files/"].join("\\n"));
    expect(first).toContain("- and 11 older ones in files/");
  }

  // An open conversation hears of it once.
  const heard = async (text: string) => {
    await say(id, text);
    const { input } = azure.requests.at(-1)!.body;
    return JSON.stringify(input.findLast((item) => JSON.stringify(item).includes(text)));
  };
  await pin("files/doors.csv");
  await pin("files/shelves.csv", false);
  expect(await heard("Two")).toContain("The user has pinned: files/doors.csv\\n");
  expect(await heard("Three")).not.toContain("pinned");

  // It stays with a new version and without the last one, and goes with the file.
  const { projects } = await host.agent;
  const saved = projects.keep(project, { kind: "files", name: "doors.csv", content: { text: "3" }, replace: true });
  expect(await pins()).toEqual(["files/doors.csv", "memory/limit.md"]);
  projects.takeBack(project, saved);
  expect((await pins()).toSorted()).toEqual(["files/doors.csv", "memory/limit.md"]);
  projects.remove(project, "files/doors.csv");
  old("files/doors.csv", "2");
  expect(await pins()).toEqual(["memory/limit.md"]);
});

test("a request goes on only in its own project", { tags: ["PROJ-20", "REQ-4"] }, async () => {
  addExpert("stock", "Stock");
  const north = await addProject({ name: "North", instructions: "Count twice" });
  const south = await addProject({ name: "South", instructions: "Count once" });
  const single = { ...ask("stock", "Count alone"), by: "For no project" };
  await restartWith({ words: ["Seven"], calls: [single, ask("stock", "Count north")] });
  await say(await createChat({ project: north }));
  await say(await createChat(), "For no project");
  const idOf = async (title: string) => (await chats()).find((chat) => chat.title === title)!.id;
  const [inNorth, alone] = [await idOf("Count north"), await idOf("Count alone")];

  const again = (request: string, title: string): Call => ({
    by: MANAGER,
    name: "ask_expert",
    args: { expert: "stock", title, message: "Again", request },
  });
  const find = { name: "find_requests", args: { words: "count" } };
  const calls = [find, again(inNorth, "x"), again(alone, "x"), ask("stock", "Count south"), find];
  await restartWith({ words: ["ok"], calls });
  const id = await createChat({ project: south });
  await say(id);
  const last = sentTo(MANAGER).at(-1)!;
  expect(last).toContain('belongs to the project \\"North\\", so it goes on only there');
  expect(last).toContain("belongs to no project, so it goes on only there");
  expect(sentTo(STOCK).some((body) => body.includes("Count twice"))).toBe(false);

  await restartWith({ words: ["ok"], calls: [again(inNorth, "x"), again(alone, "Count alone"), find] });
  await say(await createChat());
  // Outside of projects, both go on where they belong.
  expect(sentTo(STOCK).map((body) => body.includes("Count twice")).toSorted()).toEqual([false, true]);
  expect((await chats()).filter(({ request }) => request)).toHaveLength(3);

  // Each names its project. Those of the same project come first, however old they are.
  await restartWith({ words: ["ok"], calls: [find] });
  await say(await createChat({ project: north }));
  const found = sentTo(MANAGER).at(-1)!.match(/\\"title\\":\\"Count [a-z]+\\"(,\\"project\\":\\"[A-Z][a-z]+\\")?/g)!;
  expect(found[0]).toContain("North");
  expect(found).toHaveLength(3);
  expect(found.filter((text) => text.includes("project"))).toHaveLength(2);
});

test("nothing is written outside of the memory and the files", { tags: ["PROJ-5", "SAFE-6", "SAFE-7", "SAFE-11"] }, async () => {
  addExpert("stock", "Stock");
  const secret = write("secret.txt", "plum-Orchid");
  write("experts/stock/knowledge/shelves.md", "Nine shelves");
  const bad = ["../PROJECT.md", "a/b.md", "", ".hidden.md", "nul.md", "limit.txt", "a:b.md", "a. "];
  const calls = bad.map((name) => keep(STOCK, { kind: "memory", name, content: "# No" }));
  await restartWith({
    words: ["ok"],
    calls: [
      ...calls,
      keep(STOCK, { kind: "files", name: "secret.txt", copy: secret }),
      keep(STOCK, { kind: "files", name: "empty.txt" }),
      keep(STOCK, { kind: "files", name: "gone.txt", content: "" }),
      keep(STOCK, { kind: "files", name: "shelves.md", copy: "knowledge/shelves.md" }),
    ],
  });
  const project = await addProject();
  await say(await createChat({ project, expert: "stock" }));
  expect(await files(project)).toEqual([expect.objectContaining({ file: "files/shelves.md" })]);
  expect(await shown(project, "files/shelves.md")).toEqual({ text: "Nine shelves", cut: false });
  expect(sentTo(STOCK).join()).not.toContain("plum-Orchid");

  // The addresses of the app lead nowhere else either.
  const folder = join(home, "projects", project, "files");
  symlinkSync(home, join(folder, "link"), "junction");
  for (const file of ["PROJECT.md", "../../config.json", "files/../PROJECT.md", "files/link/secret.txt", "files", ""]) {
    const query = new URLSearchParams({ file });
    for (const way of ["file", "copy"]) {
      expect((await app.request(`${ORIGIN}/api/projects/${project}/${way}?${query}`)).status).toBe(404);
    }
    expect((await remove(`/api/projects/${project}/file?${query}`)).status).toBe(404);
  }
  expect(await files(project)).toHaveLength(1);
  for (const id of ["..", "%2e%2e", "none"]) {
    expect((await app.request(`${ORIGIN}/api/projects/${id}/files`)).status).toBe(404);
  }
});

test("the user saves and deletes what a project keeps", { tags: ["PROJ-6"] }, async () => {
  const project = await addProject();
  write(`projects/${project}/files/page.svg`, "<script>alert(1)</script>");
  write(`projects/${project}/files/long.txt`, "a".repeat(200_001));
  writeFileSync(join(home, "projects", project, "files", "picture.png"), Buffer.from([0x89, 0, 0xff]));
  expect(await shown(project, "files/picture.png")).toEqual({ text: null, cut: false });
  const long = await shown(project, "files/long.txt");
  expect(long).toMatchObject({ cut: true });
  expect(long.text).toHaveLength(200_000);

  const copy = await app.request(`${ORIGIN}/api/projects/${project}/copy?file=files/page.svg`);
  expect(await copy.text()).toBe("<script>alert(1)</script>");
  // The browser must not open it as a page of the app.
  expect(copy.headers.get("content-disposition")).toBe("attachment");
  expect(copy.headers.get("content-type")).toBe("application/octet-stream");

  expect((await remove(`/api/projects/${project}/file?file=files/page.svg`)).ok).toBe(true);
  expect((await files(project)).map(({ title }) => title).sort()).toEqual(["long.txt", "picture.png"]);
});

test("a page takes its limits along, and the model hears of them", { tags: ["PROJ-42", "SAFE-28"] }, async () => {
  addExpert("stock", "Stock");
  const page = (name: string, content: string, more = {}) => keep(STOCK, { kind: "files", name, content, ...more });
  const chart = '<title>Boxes</title><script src="https://pears.invalid/chart.js"></script><script>draw()</script>';
  await restartWith({
    words: ["Done"],
    calls: [
      page("fit.htm", "<p>4 boxes</p><img src='data:,'>"),
      page("chart.html", chart),
      page("chart.html", "localStorage.boxes", { part: "draw()" }),
      page("chart.md", chart),
    ],
  });
  const project = await addProject();
  await say(await createChat({ project, expert: "stock" }));
  const { input } = azure.requests.at(-1)!.body as { input: { type: string; output?: string }[] };
  const outside = "A page can't load anything. Write into it what it needs instead of https://pears.invalid/chart.js";
  const stored = "A page can't store anything in the browser, so it stops where it tries to";
  expect(input.filter(({ type }) => type === "function_call_output").map(({ output }) => String(output))).toEqual([
    "Saved as files/fit.htm",
    `Saved as files/chart.html\n${outside}`,
    `Saved as files/chart.html\n${outside}\n${stored}`,
    "Saved as files/chart.md",
  ]);
  const titles = (await files(project)).map(({ title }) => title).sort();
  expect(titles).toEqual(["Boxes", "chart", "fit.htm"]);

  const get = (way: string, file: string) =>
    app.request(`${ORIGIN}/api/projects/${project}/${way}?${new URLSearchParams({ file: `files/${file}`, version: "1" })}`);
  const shown = await get("page", "chart.html");
  expect(await shown.text()).toContain(chart);
  expect(shown.headers.get("content-type")).toMatch(/^text\/html/);
  expect(shown.headers.get("connection-allowlist")).toBe("()");
  const policy = shown.headers.get("content-security-policy")!;
  expect(policy).toContain("sandbox allow-scripts allow-forms;");
  // A copy has no headers any more.
  const copy = await (await get("copy", "chart.html")).text();
  expect(copy).toContain(chart);
  expect(policy).toContain(/content="(default-src[^"]+)"/.exec(copy)![1]);
  expect((await get("page", "chart.md")).status).toBe(400);
});

test("a result stands where it was saved, also after a restart", { tags: ["PROJ-22"] }, async () => {
  addExpert("stock", "Stock");
  const table = { kind: "files", name: "count.csv", content: "shelf,boxes\n1,4\n" };
  const calls = [
    ask("stock", "Count"),
    keep(STOCK, table),
    keep(STOCK, { ...table, content: "shelf,boxes\n1,5\n", replace: true }),
    keep(STOCK, { kind: "memory", name: "limit.md", content: "# At most 5 boxes" }),
    // It exists, so nothing is saved.
    keep(STOCK, table),
    keep(STOCK, { kind: "files", name: "why.md", content: "# Why" }),
    { by: STOCK, name: "finish_request", args: { conclusion: "4" } },
  ];
  await restartWith({ words: ["Four"], calls });
  const project = await addProject();
  const id = await createChat({ project });
  await say(id);
  const files = [{ file: "files/count.csv", version: 2 }, { file: "files/why.md", version: 1 }];
  const count = (await chats()).find(({ title }) => title === "Count")!;
  const savedIn = async (chatId: string) => {
    const { messages } = await watchUntil(chatId, () => true);
    return messages.flatMap(({ role, text, saved }) => (role === "file" ? [[text, saved?.version]] : []));
  };
  const all = [["count.csv", 1], ["count.csv", 2], ["why.md", 1]];
  expect(await savedIn(count.id)).toEqual(all);
  const { queue } = await watchUntil(id, () => true);
  expect(queue[0]!.results).toEqual([expect.objectContaining({ title: "Count", state: "done", files })]);

  // tsukibito hears of them with the answer, and they are still there when it has it.
  await say(id, "And now?");
  expect(sentTo(MANAGER).at(-1)).toContain("files/count.csv:2|files/why.md:1");
  await restartWith({ words: ["Four"], calls: [] });
  expect(await savedIn(count.id)).toEqual(all);
  const { messages } = await watchUntil(id, () => true);
  expect(messages.flatMap(({ results = [] }) => results)).toEqual([
    expect.objectContaining({ title: "Count", text: "Four", files }),
  ]);
});

test("what replaces something is a new version, and the user brings an old one back", { tags: ["PROJ-23"] }, async () => {
  addExpert("stock", "Stock");
  const report = { kind: "files", name: "report.md", content: "# Four boxes" };
  const note = { kind: "memory", name: "limit.md", content: "# At most 5 boxes" };
  const calls = [
    keep(MANAGER, report),
    keep(MANAGER, note),
    ask("stock", "Count"),
    keep(STOCK, { ...report, content: "# Five boxes", replace: true }),
    // The same again is nothing new.
    keep(STOCK, { ...report, content: "# Five boxes", replace: true }),
    keep(STOCK, { ...note, content: "# At most 9 boxes", replace: true }),
  ];
  await restartWith({ words: ["ok"], calls });
  const project = await addProject();
  const id = await createChat({ project });
  await say(id);
  const count = (await chats()).find(({ title }) => title === "Count")!;
  const about = (file: string, version?: number) =>
    new URLSearchParams({ file, ...(version && { version: String(version) }) });
  const versions = (file: string) =>
    get<FileVersion[]>(`/api/projects/${project}/versions?${about(file)}`);
  const text = async (file: string, version?: number) =>
    (await get<ShownFile>(`/api/projects/${project}/file?${about(file, version)}`)).text;

  expect(await files(project)).toContainEqual(
    expect.objectContaining({ file: "files/report.md", title: "Five boxes", version: 2, expert: "stock" }),
  );
  const first = { version: 1, chatId: id, expert: null, updatedAt: expect.any(String) };
  const second = { version: 2, chatId: count.id, expert: "stock", updatedAt: expect.any(String) };
  expect(await versions("files/report.md")).toEqual([second, first]);
  expect(await versions("memory/limit.md")).toEqual([second, first]);
  expect(await text("files/report.md", 1)).toBe("# Four boxes");
  expect(await text("files/report.md", 2)).toBe("# Five boxes");
  expect(await text("memory/limit.md", 1)).toBe("# At most 5 boxes");
  const copy = await app.request(`${ORIGIN}/api/projects/${project}/copy?${about("files/report.md", 1)}`);
  expect(await copy.text()).toBe("# Four boxes");

  // What the user has changed by hand stays, too.
  write(`projects/${project}/files/report.md`, "# Six boxes");
  const restore = (version: number) =>
    post(`/api/projects/${project}/restore`, { file: "files/report.md", version });
  expect((await restore(1)).status).toBe(204);
  expect(await text("files/report.md")).toBe("# Four boxes");
  expect(await text("files/report.md", 2)).toBe("# Six boxes");
  const third = { version: 3, restored: 1, updatedAt: expect.any(String) };
  expect(await versions("files/report.md")).toEqual([third, second, first]);

  expect((await restore(9)).status).toBe(404);
  expect((await restore(0)).status).toBe(400);
  for (const [version, status] of [["9", 404], ["0", 400], ["../1", 400]] as const) {
    const query = new URLSearchParams({ file: "files/report.md", version });
    expect((await app.request(`${ORIGIN}/api/projects/${project}/file?${query}`)).status).toBe(status);
  }

  // Deleting it leaves nothing, and another file of this name begins anew.
  await remove(`/api/projects/${project}/file?${about("files/report.md")}`);
  expect(existsSync(join(home, "projects", project, ".versions", "files", "report.md"))).toBe(false);
  write(`projects/${project}/files/report.md`, "# Seven boxes");
  expect(await versions("files/report.md")).toEqual([{ version: 1, updatedAt: expect.any(String) }]);
});

test("an expert reads the folders of the project in place", { tags: ["PROJ-7", "SAFE-6"] }, async () => {
  addExpert("stock", "Stock");
  const folder = join(tmpdir(), `results-${Date.now()}`);
  mkdirSync(folder);
  onTestFinished(() => rmSync(folder, { recursive: true }));
  writeFileSync(join(folder, "west.txt"), "1,240 boxes");
  const look: Call = { by: STOCK, name: "view", args: { path: join(folder, "west.txt") } };
  await restartWith({ words: ["ok"], calls: [look] });
  await say(await createChat({ expert: "stock" }));
  expect(sentTo(STOCK).at(-1)).not.toContain("1,240 boxes");

  await restartWith({ words: ["ok"], calls: [look] });
  await say(await createChat({ expert: "stock", project: await addProject({ folders: [folder] }) }));
  expect(sentTo(STOCK).at(-1)).toContain("1,240 boxes");
});

test("an expert changes the repositories of the project", { tags: ["PROJ-7", "DEV-1"] }, async () => {
  addExpert("stock", "Stock");
  const forge = await startFakeForge();
  const open: Call = { by: STOCK, name: "open_repository", args: { repository: "pricer" } };
  await restartWith({ words: ["ok"], calls: [open] });
  const id = await createChat({ expert: "stock" });
  await say(id);
  expect(sentTo(STOCK)[0]).not.toContain("open_repository");

  await restartWith({ words: ["ok"], calls: [open] });
  const project = await addProject({ repositories: [forge.address] });
  const other = await createChat({ expert: "stock", project });
  await post(`/api/chats/${other}/messages`, { text: "Go", model: FIRST });
  const { approvals } = await watchUntil(other, (s) => s.approvals.length > 0);
  expect(approvals[0]).toMatchObject({ kind: "repository", address: forge.address });
  await post(`/api/chats/${other}/approvals/${approvals[0]!.id}`, { decision: "once" });
  await settle();
  expect(sentTo(STOCK).at(-1)).toContain("Branch: main");
});

test(
  "tsukibito does a request itself where no expert fits",
  { tags: ["PROJ-18", "PROJ-7", "PROJ-15", "EXPERT-3"] },
  async () => {
    const itself = "You do one request that fits none of them";
    const folder = join(tmpdir(), `results-${Date.now()}`);
    mkdirSync(folder);
    onTestFinished(() => rmSync(folder, { recursive: true }));
    writeFileSync(join(folder, "west.txt"), "1,240 boxes");
    const forge = await startFakeForge();
    const count = { name: "ask_expert", args: { title: "Count", message: "Please count" } };
    const by = (name: string, args: object): Call => ({ by: itself, name, args });
    await restartWith({
      words: ["ok"],
      calls: [
        { by: MANAGER, ...count },
        by("view", { path: join(folder, "west.txt") }),
        by("create", { path: join(home, "projects", "move-the-stock", "a.md"), file_text: "Mine" }),
        by("save_to_project", { kind: "files", name: "west.txt", copy: join(folder, "west.txt") }),
        by("open_repository", { repository: "pricer" }),
        by("finish_request", { conclusion: "1,240" }),
      ],
    });
    const project = await addProject({ folders: [folder], repositories: [forge.address], model: SECOND });
    const talk = await createChat({ project });
    await post(`/api/chats/${talk}/messages`, { text: "Go", model: FIRST });
    const asked = async () => (await chats()).find(({ request }) => request);
    await expect.poll(async () => (await asked())?.request?.state).toBe("waiting");

    // It works beside the conversation, with what the project has.
    const request = await asked();
    expect(request).toMatchObject({ title: "Count", project, request: { expert: null } });
    const read = sentTo(itself);
    expect(read.at(-1)).toContain("1,240 boxes");
    expect(read.at(-1)).toContain("can be written");
    const { approvals, model } = await watchUntil(request!.id, () => true);
    expect(model).toBe(SECOND);
    expect(approvals).toMatchObject([{ kind: "repository", address: forge.address }]);
    await post(`/api/chats/${request!.id}/approvals/${approvals[0]!.id}`, { decision: "once" });
    await settle();
    expect(sentTo(itself).at(-1)).toContain("Branch: main");
    expect((await chats()).find(({ id }) => id === request!.id)!.request).toMatchObject({
      ...{ expert: null, state: "done", conclusion: "1,240" },
    });
    expect(await files(project)).toMatchObject([{ file: "files/west.txt", chatId: request!.id, expert: null }]);
    const { queue } = await watchUntil(talk, () => true);
    expect(queue.at(-1)!.results).toMatchObject([{ id: request!.id, state: "done", text: "ok" }]);

    // Outside of the project it can't open the files any more.
    writeFileSync(join(folder, "west.txt"), "1,500 boxes");
    await put(`/api/chats/${talk}/project`, { project: null });
    await restartWith({ words: ["ok"], calls: [by("view", { path: join(folder, "west.txt") })] });
    await say(request!.id, "Look again");
    expect(sentTo(itself).at(-1)).not.toContain("1,500 boxes");
  },
);

test("a project is deleted with everything in it", { tags: ["PROJ-8"] }, async () => {
  addExpert("stock", "Stock");
  const folder = write("own/west.txt", "1,240 boxes");
  const project = await addProject({ folders: [join(home, "own")] });
  const own = await createChat();
  await say(own);
  const calls = [ask("stock", "Count"), keep(STOCK, { kind: "files", name: "a.md", content: "# A" })];
  await restartWith({ words: ["a", "b", "c", "d", "e"], delayMs: 300, calls });
  await post(`/api/chats/${await createChat({ project })}/messages`, { text: "Go", model: FIRST });
  await expect.poll(() => files(project)).toHaveLength(1);

  // Also while an expert is still at work
  expect((await remove(`/api/projects/${project}`)).status).toBe(204);
  await settle();
  expect(await projects()).toEqual([]);
  expect((await chats()).map(({ id }) => id)).toEqual([own]);
  expect(existsSync(join(home, "projects", project))).toBe(false);
  expect(existsSync(folder)).toBe(true);
  expect((await post("/api/chats", { model: FIRST, project })).status).toBe(404);
});

test("the conversations stay when the folder of a project is gone", { tags: ["PROJ-9"] }, async () => {
  const project = await addProject();
  const id = await createChat({ project });
  await say(id);
  rmSync(join(home, "projects", project), { recursive: true });
  await restartWith({ words: ["Fine"] });
  expect((await say(id, "Still there?")).messages).toHaveLength(4);
  expect((await chats())[0]).not.toHaveProperty("project");
  // A new project with the same name doesn't get them.
  expect(await addProject()).toBe(`${project}-2`);
});

const setState = (id: string, state: ProjectState) => put(`/api/projects/${id}/state`, { state });
const finish = (by: string): Call => ({ by, name: "finish_request", args: { conclusion: "Counted" } });

/** The state of each request by its title */
async function states(): Promise<Record<string, string>> {
  const requests = (await chats()).filter(({ request }) => request);
  return Object.fromEntries(requests.map(({ title, request }) => [title, request!.state]));
}

test("a paused project goes on where it was", { tags: ["PROJ-13"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  const calls = [[ask("stock", "Count"), ask("sales", "Sell")]];
  const slow = { words: ["a", "b", "c", "d", "e"], delayMs: 300 };
  await restartWith({ ...slow, calls }, { parallelRequests: 1 });
  const id = await addProject();
  const talk = await createChat({ project: id });
  const other = await createChat();
  await post(`/api/chats/${talk}/messages`, { text: "Both", model: FIRST });
  await expect.poll(async () => Object.values(await states()).sort()).toEqual(["queued", "working"]);
  const working = (await chats()).find(({ request }) => request?.state === "working")!;
  await watchUntil(working.id, (s) => s.messages.some(({ role }) => role === "assistant"));

  expect((await setState(id, "paused")).ok).toBe(true);
  expect((await projects())[0]!.state).toBe("paused");
  expect(Object.values(await states())).toEqual(["queued", "queued"]);
  // Everything else goes on, and what the user says in the project waits.
  await say(other, "Hello");
  await post(`/api/chats/${talk}/messages`, { text: "And then?", model: FIRST });
  const { queue, running } = await watchUntil(talk, () => true);
  expect({ running, last: queue.at(-1)!.text }).toEqual({ running: false, last: "And then?" });
  const before = azure.requests.length;
  await restartWith({ words: ["Here it is"], calls: [finish(STOCK), finish(SALES)] });
  await settle();
  expect(Object.values(await states())).toEqual(["queued", "queued"]);
  expect(azure.requests.length).toBeLessThanOrEqual(before);

  azure.requests.length = 0;
  await setState(id, "active");
  await settle();
  expect(await states()).toEqual({ Count: "done", Sell: "done" });
  const { messages } = await watchUntil(working.id, () => true);
  expect(messages.map(({ role }) => role)).toContain("resume");
  expect(sentTo("You were interrupted before you had finished").length).toBeGreaterThan(0);
  expect((await watchUntil(talk, () => true)).messages.map(({ text }) => text)).toContain("And then?");
});

test("a question comes again after a pause, however often there is one", { tags: ["PROJ-13"] }, async () => {
  addExpert("stock", "Stock");
  const path = join(home, "experts", "stock", "knowledge", "pears.md");
  const learn = { by: STOCK, name: "create", args: { path, file_text: "In bags" } };
  // More often than the app begins with a message that brings it down.
  const ROUNDS = 6;
  await restartWith({ words: ["Certainly"], calls: [ask("stock", "Count"), ...Array<Call>(ROUNDS + 1).fill(learn)] });
  const id = await addProject();
  await post(`/api/chats/${await createChat({ project: id })}/messages`, { text: "Go", model: FIRST });
  const count = async () => (await chats()).find(({ title }) => title === "Count")!;
  const asked = () => expect.poll(async () => (await count()).request!.approvals.length).toBe(1);
  await asked();
  for (let round = 0; round < ROUNDS; round++) {
    await setState(id, round % 2 ? "archived" : "paused");
    expect((await count()).request).toMatchObject({ state: "queued", approvals: [] });
    await setState(id, "active");
    await asked();
  }
  const { id: chat, request } = await count();
  await post(`/api/chats/${chat}/approvals/${request!.approvals[0]!.id}`, { decision: "once" });
  await settle();
  expect(readFileSync(path, "utf8")).toContain("In bags");
  expect((await count()).request!.problem).toBeUndefined();
});

/** The project of everything that was used in this month */
async function usedBy(): Promise<(string | undefined)[]> {
  const { records } = await get<UsageReport>(`/api/usage?month=${localDay(new Date()).slice(0, 7)}`);
  return records.map(({ project }) => project);
}

test("a project has a model and an effort of its own", { tags: ["PROJ-15", "PROJ-16", "USAGE-1"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales", `model: ${SECOND}\n`);
  const calls = [ask("stock", "Count"), ask("sales", "Sell")];
  await restartWith({ words: ["Certainly"], calls }, { defaultModel: SECOND });
  const project = await addProject({ model: FIRST, effort: "low" });
  const talk = await createChat({ project });
  await post(`/api/chats/${talk}/messages`, { text: "Both", model: SECOND });
  await settle();
  const base = { title: "Morning count", message: "Count", maxTokens: 200_000, maxRunsPerDay: 9 };
  const when = { kind: "schedule", time: "07:30", days: [] };
  await post("/api/triggers", { ...base, when, expert: "stock", project, enabled: true });
  const [trigger] = (await get<Triggers>("/api/triggers")).triggers;
  await post(`/api/triggers/${trigger!.id}/run`, {});
  await settle();

  const used = [];
  for (const { id, title, request } of await chats()) {
    if (!request) continue;
    const { model, effort } = await watchUntil(id, () => true);
    used.push([title, model, effort]);
  }
  expect(used.sort()).toEqual([
    ["Count", FIRST, "low"],
    ["Morning count", FIRST, "low"],
    // The second model of Azure OpenAI knows no effort.
    ["Sell", SECOND, WITH_CLAUDE ? "low" : null],
  ]);
  expect(new Set(await usedBy())).toEqual(new Set([project]));

  // What isn't set isn't in the file.
  const profile = () => readFileSync(join(home, "projects", project, "PROJECT.md"), "utf8");
  expect(profile()).toContain("effort: low");
  await patch(`/api/projects/${project}`, { effort: null, managerEffort: "high" });
  expect(profile()).not.toContain("effort");
  expect(profile()).toContain("managerEffort: high");
  expect(await projects()).toMatchObject([{ model: FIRST, effort: null, managerEffort: "high" }]);
});

test("a request doesn't get the model that is only for tsukibito", { tags: ["PROJ-15"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["Certainly"], calls: [ask("stock", "Count")] }, { defaultModel: FIRST });
  const project = await addProject({ managerModel: SECOND });
  const modelOfRequest = async (model: string) => {
    await post(`/api/chats/${await createChat({ project })}/messages`, { text: "Go", model });
    await settle();
    // The newest one comes first.
    const { id } = (await chats()).find(({ request }) => request)!;
    return (await watchUntil(id, () => true)).model;
  };
  expect(await modelOfRequest(SECOND)).toBe(FIRST);
  // What the user chooses for one conversation counts for its requests, too.
  await patch(`/api/projects/${project}`, { managerModel: null });
  await restartWith({ words: ["Certainly"], calls: [ask("stock", "Count")] }, { defaultModel: FIRST });
  expect(await modelOfRequest(SECOND)).toBe(SECOND);
});

test("a conversation moves into a project and out of it", { tags: ["PROJ-17", "PROJ-13"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  await restartWith({ words: ["a", "b", "c", "d"], calls: [ask("stock", "Count")], delayMs: 100 });
  const project = await addProject({ instructions: "Count twice", experts: ["stock"] });
  const talk = await createChat();
  await say(talk);
  const move = (chatId: string, project: string | null) => put(`/api/chats/${chatId}/project`, { project });
  const places = async () => (await chats()).map((chat) => chat.project ?? null);

  expect((await move(talk, project)).status).toBe(204);
  // The request that was made in it goes with it, and so does what both have used.
  expect(await places()).toEqual([project, project]);
  expect(new Set(await usedBy())).toEqual(new Set([project]));
  await say(talk, "And now?");
  expect(sentTo(MANAGER).at(-1)).toContain("Count twice");
  await move(talk, null);
  expect(await places()).toEqual([null, null]);
  expect(new Set(await usedBy())).toEqual(new Set([undefined]));
  await say(talk, "And now?");
  expect(sentTo(MANAGER).at(-1)).not.toContain("Count twice");

  // In a paused project the reply breaks off, and it goes on outside of it.
  await setState(project, "paused");
  await post(`/api/chats/${talk}/messages`, { text: "Slowly", model: FIRST });
  await watchUntil(talk, (s) => s.running);
  await move(talk, project);
  expect((await watchUntil(talk, () => true)).running).toBe(false);
  await move(talk, null);
  await settle();
  const { messages } = await watchUntil(talk, (s) => !s.running);
  expect(messages.at(-1)).toMatchObject({ role: "assistant", text: "abcd" });

  const other = await createChat({ expert: "sales" });
  await say(other);
  const refused = await move(other, project);
  expect(await refused.json()).toEqual({ error: { code: "expert-not-in-project", detail: "Sales" } });
  // Neither does a conversation move without the requests that were made in it.
  const lacking = await addProject({ name: "Sell the stock", experts: ["sales"] });
  expect(await (await move(talk, lacking)).json()).toEqual({
    error: { code: "expert-not-in-project", detail: "Stock" },
  });
  expect((await move(talk, "nowhere")).status).toBe(404);
  expect((await move("nobody", project)).status).toBe(404);
  expect(await places()).toEqual([null, null, null]);
});

test("the user corrects the memory of a project by hand", { tags: ["PROJ-33"] }, async () => {
  const project = await addProject();
  const folder = `projects/${project}`;
  write(`${folder}/memory/limit.md`, "# At most 5 boxes\n");
  write(`${folder}/files/count.csv`, "5\n");
  const note = async () => (await files(project)).find(({ file }) => file === "memory/limit.md")!;
  const correct = (change: object) => put(`/api/projects/${project}/file`, change);

  const { file, updatedAt } = await note();
  expect((await correct({ file, text: "# At most 9 boxes\n", updatedAt })).status).toBe(204);
  expect(await note()).toMatchObject({ title: "At most 9 boxes" });
  expect((await shown(project, file)).text).toBe("# At most 9 boxes\n");
  const query = new URLSearchParams({ file });
  const versions = await get<FileVersion[]>(`/api/projects/${project}/versions?${query}`);
  expect(versions).toMatchObject([{ version: 2 }, { version: 1, updatedAt }]);

  // An expert writes while the user does.
  const seen = (await note()).updatedAt;
  write(`${folder}/${file}`, "# At most 7 boxes\n");
  utimesSync(join(home, folder, file), new Date(), new Date(Date.parse(seen) + 1000));
  const late = await correct({ file, text: "# At most 3 boxes\n", updatedAt: seen });
  expect(late.status).toBe(409);
  expect(await late.json()).toEqual({ error: { code: "note-changed", detail: file } });
  expect((await note()).title).toBe("At most 7 boxes");
  expect((await correct({ file, text: " \n", updatedAt: (await note()).updatedAt })).status).toBe(400);

  // What belongs to neither the memory nor the files can't be changed this way.
  const others = ["memory/../files/count.csv", "PROJECT.md", "memory/../PROJECT.md", "files/../PROJECT.md"];
  for (const other of [...others, "memory/none.md"]) {
    const updatedAt = statSync(join(home, folder, other), { throwIfNoEntry: false })?.mtime.toISOString() ?? seen;
    const { status } = await correct({ file: other, text: "9", updatedAt });
    expect([other, status >= 400 && status < 500]).toEqual([other, true]);
  }
  expect((await shown(project, "files/count.csv")).text).toBe("5\n");
  expect((await projects())[0]).toMatchObject({ name: "Move the stock", problem: null });
  expect(azure.requests).toEqual([]);
});

test("the user rewrites a result by hand", { tags: ["PROJ-40"] }, async () => {
  const project = await addProject();
  const rewrite = async (name: string, former: string | Buffer, text: string) => {
    const file = `files/${name}`;
    const path = write(`projects/${project}/${file}`, former);
    const { updatedAt } = (await files(project)).find((each) => each.file === file)!;
    const { status } = await put(`/api/projects/${project}/file`, { file, text, updatedAt });
    return { status, now: readFileSync(path) };
  };

  expect(await rewrite("a.md", "# Four\n", "# Five\n")).toEqual({ status: 204, now: Buffer.from("# Five\n") });
  // A field for text has no line ends as on Windows, and no mark for Excel.
  expect((await rewrite("b.csv", "\uFEFFa,b\r\n1,2\r\n", "a,b\n1,3\n")).now.toString()).toBe("\uFEFFa,b\r\n1,3\r\n");
  const japanese = await rewrite("c.csv", JAPANESE_TEXT_IN_SHIFT_JIS, `${JAPANESE_TEXT},1`);
  expect(japanese.now.toString()).toBe(`\uFEFF${JAPANESE_TEXT},1`);
  const picture = Buffer.from([0, 1, 2, 255]);
  expect(await rewrite("d.xlsx", picture, "a,b")).toEqual({ status: 400, now: picture });
});

test("the user sees how many tokens a project adds to each conversation", { tags: ["PROJ-32"] }, async () => {
  const project = await addProject({ goal: "Empty by March", instructions: "Count twice" });
  const share = () => get<ProjectShare>(`/api/projects/${project}/share`);
  const empty = await share();
  expect(empty).toMatchObject({ goal: 3, instructions: 2, list: 0 });

  // What is said to be added is about what the model gets on top of a conversation without a project.
  const sizeOf = async (chat: string) => {
    const before = azure.requests.length;
    await say(chat);
    const { instructions, tools } = azure.requests[before]!.body as unknown as Body;
    return estimateTokens(instructions + JSON.stringify(tools));
  };
  const added = (await sizeOf(await createChat({ project }))) - (await sizeOf(await createChat()));
  const { goal, instructions, list, rest } = empty;
  const total = goal + instructions + list + rest;
  // Outside, tsukibito hears instead how to find the project that some work belongs to.
  expect(Math.abs(total - added) / added).toBeLessThan(0.2);

  // Only the list of the newest notes grows with the memory, and not without end.
  write(`projects/${project}/memory/limit.md`, `# At most 5 boxes\n\n${"Because of the fire doors. ".repeat(99)}`);
  const one = await share();
  expect(one.list).toBeGreaterThan(0);
  expect(one.list).toBeLessThan(30);
  expect(one).toMatchObject({ goal, instructions });
  for (let i = 0; i < LISTED.memory + 20; i++) write(`projects/${project}/memory/${i}.md`, "# Shelf");
  const many = (await share()).list;
  for (let i = 0; i < 20; i++) write(`projects/${project}/memory/more-${i}.md`, "# Shelf");
  expect((await share()).list).toBeLessThan(many * 1.2);
});

test("tsukibito starts anew in a project, and goes on with its reply", { tags: ["PROJ-31"] }, async () => {
  addExpert("stock", "Stock");
  const words = ["a", "b", "c", "d"];
  await restartWith({ words });
  const project = await addProject();
  const idle = await createChat({ project });
  await say(idle);
  const goesOn = Promise.withResolvers<void>();
  await restartWith({ words, until: goesOn.promise });
  const talk = await createChat({ project });
  const request = await createChat({ project, expert: "stock" });
  for (const id of [talk, request]) await post(`/api/chats/${id}/messages`, { text: "Slowly", model: FIRST });
  const isWriting = ({ messages }: ChatState) => messages.at(-1)?.role === "assistant";
  await Promise.all([talk, request].map((id) => watchUntil(id, isWriting)));
  const before = await host.agent.then((agent) => agent.open(idle));

  expect((await post(`/api/projects/${project}/restart`, {})).status).toBe(204);
  goesOn.resolve();
  await settle();
  const [own, asked] = await Promise.all([talk, request].map((id) => watchUntil(id, (s) => !s.running)));
  expect(own!.messages.map(({ role }) => role)).toContain("resume");
  expect(own!.messages.at(-1)).toMatchObject({ role: "assistant", text: "abcd" });
  expect(asked!.messages.map(({ role }) => role)).toEqual(["user", "assistant"]);
  // Also those that wait for the user begin anew, with everything that was said.
  const after = await host.agent.then((agent) => agent.open(idle));
  expect(after).not.toBe(before);
  expect(after!.state.messages.at(-1)).toMatchObject({ text: "abcd" });
});

test("automatic work can belong to a project", { tags: ["PROJ-12", "PROJ-13", "AUTO-7"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  const results = join(home, "results-of-the-batch");
  mkdirSync(results);
  const trigger = {
    ...{ expert: "stock", title: "Morning count", message: "Count the apples" },
    ...{ when: { kind: "files", path: join(results, "*.csv") }, maxTokens: 200_000, maxRunsPerDay: 9 },
  };
  await restartWith({ words: ["Certainly"], calls: [{ by: MANAGER, name: "save_trigger", args: trigger }] });
  const id = await addProject({ instructions: "Count twice", experts: ["stock"] });
  const talk = await createChat({ project: id });
  await post(`/api/chats/${talk}/messages`, { text: "Every morning", model: FIRST });
  const { approvals } = await watchUntil(talk, (s) => s.approvals.length > 0);
  await post(`/api/chats/${talk}/approvals/${approvals[0]!.id}`, { decision: "once" });
  await settle();
  const saved = async () => (await get<Triggers>("/api/triggers")).triggers;
  expect(await saved()).toMatchObject([{ title: "Morning count", project: id, enabled: true }]);

  /** Has a file come, if it is named, and returns the runs. A file counts once it is the same in two checks. */
  async function arrive(name?: string): Promise<ChatSummary[]> {
    if (name) writeFileSync(join(results, name), "1");
    for (const _ of [1, 2]) await (await host.agent).triggers.check();
    await settle();
    return (await chats()).filter(({ request }) => request?.trigger);
  }
  expect(await arrive("one.csv")).toMatchObject([{ title: "Morning count", project: id }]);
  expect(sentTo(STOCK).at(-1)).toContain("Count twice");
  await setState(id, "paused");
  expect(await arrive("two.csv")).toHaveLength(1);
  await setState(id, "active");
  expect(await arrive()).toHaveLength(1);
  expect(await arrive("three.csv")).toHaveLength(2);

  // Whoever has left the project doesn't start in it.
  await patch(`/api/projects/${id}`, { experts: ["sales"] });
  expect(await arrive("four.csv")).toHaveLength(2);
  const problem = { code: "expert-not-in-project", detail: "Stock" };
  expect((await saved())[0]!.lastRun).toMatchObject({ problem });
  await remove(`/api/projects/${id}`);
  expect(await saved()).toEqual([]);
});
