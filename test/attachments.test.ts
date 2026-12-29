import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import type { ChatSummary } from "../shared/chat.ts";
import { nameOf, type ProjectRoom, type SentFile, type ShownFile } from "../shared/projects.ts";
import type { Call, FakeOptions } from "./fake-azure.ts";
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
  put,
  restartWith,
  settle,
  start,
  watchUntil,
} from "./harness.ts";
import { JAPANESE_TEXT, JAPANESE_TEXT_IN_SHIFT_JIS } from "./multilingual.ts";
import { makePdf } from "./pdf.ts";

const MANAGER = "Like the manager of an entertainer";
const STOCK = "Instructions for stock";
const SALES = "Instructions for sales";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
/** What a JPEG begins with. Nobody here looks at the rest */
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

afterEach(() => vi.useRealTimers());

type Files = Record<string, string | Buffer>;

const send = (id: string, text: string, files: Files = {}) =>
  post(`/api/chats/${id}/messages`, {
    text,
    model: FIRST,
    files: Object.entries(files).map(([name, content]) => ({ name, data: Buffer.from(content).toString("base64") })),
  });

/** Sends a message to tsukibito, or to an expert, and waits until everybody is done with it. */
async function say(text: string, files: Files, options: Partial<FakeOptions> & { to?: object; id?: string } = {}) {
  const { to = {}, id = "", ...fake } = options;
  await restartWith({ words: ["ok"], ...fake });
  const chat = id || (await createChat(to));
  expect((await send(chat, text, files)).status).toBe(202);
  await settle();
  return chat;
}

/** What the requests with this text have sent */
const sentTo = (who: string) =>
  azure.requests.map(({ body }) => JSON.stringify(body)).filter((request) => request.includes(who));
/** What the model got back from its last call */
const lastAnswer = () => {
  const { input } = azure.requests.at(-1)!.body;
  const answers = (input as { type?: string }[]).filter(({ type }) => type === "function_call_output");
  return JSON.stringify(answers.at(-1));
};
const read = (args: object, by?: string): Call => ({ by, name: "read_attachment", args });
const ask = (by: string, expert: string, more: object = {}): Call => ({
  ...{ by, name: "ask_expert" },
  args: { expert, title: `Ask ${expert}`, message: "Please check", ...more },
});
/** Too long to go along with a message */
const csv = (boxes: number) => `Boxes: ${boxes}\n${"Pears\n".repeat(5000)}`;
const placeOf = (content: string) =>
  join(home, "attachments", createHash("sha256").update(content).digest("hex").slice(0, 32), "file.csv");
const findIn = (content: string) => ({
  name: "grep",
  args: { pattern: "Boxes.*", path: placeOf(content), output_mode: "content" },
});
const contents = () => readdirSync(join(home, "attachments"));
const requestTo = async (expert: string) =>
  (await get<ChatSummary[]>("/api/chats")).find(({ request }) => request?.expert === expert)!.id;
const messagesOf = async (id: string) => (await watchUntil(id, () => true)).messages;
const sentFiles = (project: string) => get<SentFile[]>(`/api/projects/${project}/attached`);
const addProject = async (name: string) => (await (await post("/api/projects", { name })).json()).id;

test("opens the pages of a PDF that it needs", { tags: ["FILE-1", "FILE-3"] }, async () => {
  const pdf = makePdf(["Boxes: 96\nPears", "", ...Array(8).fill(`${"x".repeat(100)}\n`.repeat(30)), "Boxes: 120"]);
  const files = { "stock.pdf": pdf, "old.pdf": makePdf([JAPANESE_TEXT_IN_SHIFT_JIS], "90ms-RKSJ-H") };
  const id = await say("Read", files);
  const [first] = sentTo("Read");
  expect(first).toContain('<attached-file name=\\"stock.pdf\\" size=\\"');
  expect(first).toContain('open-with=\\"read_attachment\\"/>');
  expect(first).not.toContain(pdf.toString("base64").slice(0, 40));

  const answer = async (args: object) => {
    await say("Go on", {}, { id, calls: [read(args)] });
    return lastAnswer();
  };
  const start = await answer({ name: "stock.pdf" });
  expect(start).toContain("(page 1 to 8 of 11. Go on with page 9)");
  expect(start).toContain("Boxes: 96\\nPears");
  expect(start).toContain("[page 2]\\n(no text, so look at it with picture)");
  expect(await answer({ name: "stock.pdf", page: 11 })).toContain("(page 11 to 11 of 11)\\n[page 11]\\nBoxes: 120");
  expect(await answer({ name: "stock.pdf", page: 12 })).toContain("Failed: There are only 11 pages");
  expect(await answer({ name: "stock.pdf", words: "boxes 120" })).toContain('"[page 11] Boxes: 120"');
  expect(await answer({ name: "stock.pdf", words: "apples" })).toContain("Nothing found");
  expect(await answer({ name: "old.pdf" })).toContain(JAPANESE_TEXT);
  expect(await answer({ name: "a.pdf" })).toContain("There are: stock.pdf, old.pdf");
});

test("sees the page of a PDF as a picture", { tags: ["FILE-3"] }, async () => {
  await say("Look", { "scan.pdf": makePdf(["96"]) }, { calls: [read({ name: "scan.pdf", picture: true })] });
  const sent = sentTo("Look").at(-1)!;
  expect(sent).toContain("Page 1 of 1");
  const [picture = ""] = /iVBOR[\w+/=]+/.exec(sent) ?? [];
  // The size stands at the beginning of a PNG.
  expect(Buffer.from(picture, "base64").readUInt32BE(16)).toBe(1500);
});

test("says why it can't read a PDF", { tags: ["FILE-3"] }, async () => {
  await say("Read", { "a.pdf": "%PDF-1.4\n%%EOF" }, { calls: [read({ name: "a.pdf" })] });
  expect(lastAnswer()).toContain("Failed: Invalid PDF structure");
});

test("opens a long text in pages", { tags: ["FILE-3"] }, async () => {
  const rows = Array.from({ length: 4000 }, (_, row) => `row ${row},${row * 7}`).join("\n");
  const wide = `${"a".repeat(9000)} pears`;
  const id = await say("Read", { "stock.csv": rows, "wide.txt": wide.repeat(3) });
  expect(sentTo("Read")[0]).not.toContain("row 17,");

  await say("Go on", {}, { id, calls: [read({ name: "stock.csv" })] });
  expect(lastAnswer()).toContain("[page 1]\\nrow 0,0\\nrow 1,7\\n");
  expect(lastAnswer()).toMatch(/\(page 1 to 5 of \d+\. Go on with page 6\)/);
  await say("Go on", {}, { id, calls: [read({ name: "stock.csv", words: "3999,27993" })] });
  expect(lastAnswer()).toMatch(/\[page \d+\] row 3999,27993/);
  await say("Go on", {}, { id, calls: [read({ name: "stock.csv", words: "row" })] });
  expect(lastAnswer()).toMatch(/\(and \d+ more pages\)/);
  await say("Go on", {}, { id, calls: [read({ name: "wide.txt", words: "pears" })] });
  expect(lastAnswer()).toContain("aaaa pears");
  await say("Go on", {}, { id, calls: [read({ name: "wide.txt", page: 99 })] });
  expect(lastAnswer()).toContain("There are only");
});

test("shows the names of files again after a restart", { tags: ["FILE-3", "CHAT-4"] }, async () => {
  // Pasted pictures all have the same name.
  const id = await say("Look", { "image.png": PNG });
  await say("And this", { "image.png": JPEG, 'a "b".txt': "Pears" }, { id });
  await say("Once more", { "image.png": PNG }, { id });
  const named = async () => (await messagesOf(id)).flatMap(({ role, text, files }) => (role === "user" ? [[text, files]] : []));
  const names = [
    ["Look", ["image.png"]],
    ["And this", ["image (2).png", "a _b_.txt"]],
    ["Once more", ["image.png"]],
  ];
  expect(await named()).toEqual(names);
  await restartWith({ words: ["ok"] });
  expect(await named()).toEqual(names);
});

test("a file names the conversation in the list only if there is no text", { tags: ["FILE-3", "CHAT-7"] }, async () => {
  await say("", { "stock.pdf": makePdf(["96"]) });
  expect(await get("/api/chats")).toMatchObject([{ title: "stock.pdf" }]);
  await say("Count them", { "stock.pdf": makePdf(["96"]), "shelf.png": PNG });
  expect(await get("/api/chats")).toMatchObject([{ title: "Count them" }, { title: "stock.pdf" }]);
});

test("an expert gets the files of the message that tsukibito asks it about", { tags: ["FILE-4"] }, async () => {
  addExpert("stock", "Stock");
  const files = { "shelf.png": PNG, "count.txt": "96 boxes", "stock.pdf": makePdf(["120 boxes"]) };
  const calls = [ask(MANAGER, "stock"), read({ name: "stock.pdf" }, STOCK)];
  const id = await say("Have it checked", files, { calls });

  const [first, second] = sentTo(STOCK);
  expect(first).toContain(PNG.toString("base64"));
  expect(first).toContain("96 boxes");
  expect(first).not.toContain("120 boxes");
  expect(second).toContain("120 boxes");
  expect(sentTo(MANAGER).at(-1)).toContain("It has these files: shelf.png, count.txt, stock.pdf");
  expect((await messagesOf(await requestTo("stock")))[0]!.files).toEqual(Object.keys(files));

  // Later, only what is named goes along, also to a request that goes on.
  const request = await requestTo("stock");
  await say("Ask again", {}, { id, calls: [ask(MANAGER, "stock", { request, title: "Ask stock" })] });
  expect((await messagesOf(request)).findLast(({ role }) => role === "user")!.files).toBeUndefined();
  await say("Ask for the picture", {}, { id, calls: [ask(MANAGER, "stock", { request, files: ["shelf.png"] })] });
  expect((await messagesOf(request)).findLast(({ role }) => role === "user")!.files).toEqual(["shelf.png"]);
  await say("And that", {}, { id, calls: [ask(MANAGER, "stock", { files: ["none.png"] })] });
  expect(lastAnswer()).toContain("There are: shelf.png, count.txt, stock.pdf");
});

test("files go on to whoever helps, and to whoever takes over", { tags: ["FILE-4", "THREAD-5"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  const project = (await (await post("/api/projects", { name: "Move the stock" })).json()).id;
  const calls = [ask(MANAGER, "stock"), ask(STOCK, "sales", { files: ["count.txt"] })];
  await say("Have it checked", { "count.txt": "96 boxes", "shelf.png": PNG }, { calls, to: { project } });
  const [helped] = sentTo(SALES);
  expect(helped).toContain("96 boxes");
  expect(helped).not.toContain("shelf.png");

  const thread = await requestTo("stock");
  const { id } = await (await put(`/api/chats/${thread}/lead`, { expert: "sales" })).json();
  await say("Go on", {}, { id, calls: [read({ name: "shelf.png" }, SALES)] });
  const [first, second] = sentTo("in charge of this request, ");
  expect(first).toContain("Files that were attached:");
  expect(first).not.toContain(PNG.toString("base64"));
  expect(second).toContain(PNG.toString("base64"));
});

test("the files of a project are read like attached ones", { tags: ["PROJ-50"] }, async () => {
  const project = (await (await post("/api/projects", { name: "Move the stock" })).json()).id;
  const add = (name: string, body: string | Buffer) =>
    app.request(`${ORIGIN}/api/projects/${project}/files?name=${name}`, { method: "PUT", body: new Uint8Array(Buffer.from(body)) });
  await add("stock.pdf", makePdf(["Boxes: 96\nPears", "", "Boxes: 120"]));
  await add("shelf.png", PNG);
  await add("large.png", Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)]));
  const id = await say("Hello", {}, { to: { project } });
  const answer = async (args: object) => {
    await say("Go on", {}, { id, calls: [{ name: "read_from_project", args }] });
    return lastAnswer();
  };
  expect(await answer({ file: "files/stock.pdf" })).toContain("(page 1 to 3 of 3)\\n[page 1]\\nBoxes: 96\\nPears");
  expect(await answer({ file: "files/stock.pdf", page: 3 })).toContain("(page 3 to 3 of 3)\\n[page 3]\\nBoxes: 120");
  expect(await answer({ file: "files/stock.pdf", words: "120" })).toContain('"[page 3] Boxes: 120"');
  await answer({ file: "files/stock.pdf", page: 1, picture: true });
  expect(sentTo("Page 1 of 3").at(-1)).toMatch(/iVBOR[\w+/=]+/);
  await answer({ file: "files/shelf.png" });
  expect(sentTo("Go on").at(-1)).toContain(PNG.toString("base64"));
  expect(await answer({ file: "files/large.png" })).toContain("too large");
});

test("what is attached is kept in the project", { tags: ["PROJ-47"] }, async () => {
  const project = (await (await post("/api/projects", { name: "Move the stock" })).json()).id;
  const id = await say("Read", { "count.csv": csv(96) }, { to: { project } });
  const keep = async (name: string) => (await post(`/api/projects/${project}/files`, { chat: id, name })).json();
  expect(await keep("count.csv")).toEqual({ file: "files/count.csv", version: 1, isNew: true });
  expect(await keep("count.csv")).toEqual({ file: "files/count.csv", version: 1, isNew: false });
  expect((await host.agent).projects.read(project, "files/count.csv")).toBe(csv(96));

  // Two conversations with the same file take the room of one.
  const attached = async () => (await get<ProjectRoom>(`/api/projects/${project}/storage`)).attached;
  expect(await attached()).toBe(csv(96).length);
  await say("Read", { "same.csv": csv(96) }, { to: { project } });
  await say("Read", { "elsewhere.csv": csv(120) });
  expect(await attached()).toBe(csv(96).length);
  expect(await keep("other.csv")).toEqual({ error: { code: "note-not-found", detail: "other.csv" } });
});

test("what is attached to a message is open to the whole project", { tags: ["PROJ-54", "FILE-4", "FILE-6"] }, async () => {
  addExpert("stock", "Stock");
  const project = await addProject("Move the stock");
  const content = csv(96);
  const first = await say("Count the pears", { "count.csv": content, ".env": "TOKEN=1" }, { to: { project } });
  const [sent, ...more] = await sentFiles(project);
  expect(more).toEqual([]);
  const file = `attached/${createHash("sha256").update(content).digest("hex").slice(0, 8)}/count.csv`;
  expect(sent).toEqual({ file, size: content.length, isImage: false, chatId: first, attachedAt: expect.stringMatching(/^2\d{3}-.*Z$/) });

  // tsukibito finds it by its name or by the conversation, reads it, and hands it on.
  const look = (args: object, by = MANAGER): Call => ({ by, name: "read_from_project", args });
  const calls = [
    look({ words: "COUNT pears" }),
    look({ words: "apples" }),
    { by: MANAGER, name: "read_request", args: { id: first } },
    look({ file, words: "boxes" }),
    read({ name: file }, MANAGER),
    ask(MANAGER, "stock", { files: [file] }),
  ];
  const other = await say("Compare", {}, { to: { project }, calls });
  const [begin, listed, nothing, said, found, opened] = sentTo("Compare");
  expect(begin).toContain("attachments of this project");
  expect(begin).not.toContain("count.csv");
  expect(listed).toMatch(new RegExp(`- ${file}: attached on 2\\d{3}-\\d\\d-\\d\\d in .{1,3}Count the pears`));
  expect(nothing).toContain("Nothing found");
  expect(said).toContain(`<attached-file name=\\"${file}\\"`);
  expect(said).not.toContain(".env");
  expect(found).toContain("[page 1] Boxes: 96");
  expect(opened).toContain("(page 1 to 5 of 8. Go on with page 6)");
  const request = await requestTo("stock");
  expect(await messagesOf(request)).toMatchObject([{ files: ["count.csv"] }, {}]);

  // An expert who gets it this way can work with it at once.
  const calledUp = [look({ file }, STOCK), { by: STOCK, ...findIn(content) }];
  await say("Count them", {}, { to: { project, expert: "stock" }, calls: calledUp });
  const [, answered] = sentTo("Count them");
  expect(answered).toContain(JSON.stringify(placeOf(content)).slice(1, -1));
  expect(lastAnswer()).toContain("Boxes: 96");

  // It is there once, and stays as long as one of them has it.
  expect(contents()).toHaveLength(2);
  expect(await sentFiles(project)).toEqual([sent]);
  await app.request(`${ORIGIN}/api/chats/${first}`, { method: "DELETE" });
  expect(await sentFiles(project)).toMatchObject([{ file, chatId: other }]);
  expect(contents()).toHaveLength(1);
});

test("the screen gets what is attached as its kind", { tags: ["PROJ-54"] }, async () => {
  const project = await addProject("Move the stock");
  const files = { "note.txt": JAPANESE_TEXT_IN_SHIFT_JIS, "count.pdf": makePdf(["96 boxes"]), "shelf.png": PNG };
  await say("Look", files, { to: { project } });
  const seen = (await sentFiles(project)).map(async ({ file, isImage }) => {
    const query = new URLSearchParams({ file });
    const { text } = await get<ShownFile>(`/api/projects/${project}/file?${query}`);
    const copy = await app.request(`${ORIGIN}/api/projects/${project}/copy?${query}`);
    return [nameOf(file), { text, isImage, type: copy.headers.get("content-type"), size: (await copy.bytes()).length }];
  });
  const type = "application/octet-stream";
  expect(Object.fromEntries(await Promise.all(seen))).toEqual({
    "note.txt": { text: JAPANESE_TEXT, isImage: false, type, size: Buffer.byteLength(JAPANESE_TEXT) },
    "count.pdf": { text: null, isImage: false, type, size: files["count.pdf"].length },
    "shelf.png": { text: null, isImage: true, type: "image/png", size: PNG.length },
  });
});

test("nobody outside of the project gets it, and no secrets go around", { tags: ["PROJ-54", "FILE-6"] }, async () => {
  const project = await addProject("Move the stock");
  const id = await say("Keep this", { "count.csv": csv(96), ".env": `${"TOKEN=1\n".repeat(4000)}` }, { to: { project } });
  const [{ file }] = (await sentFiles(project)) as [SentFile];
  const secret = `attached/${createHash("sha256").update("TOKEN=1\n".repeat(4000)).digest("hex").slice(0, 8)}/.env`;
  const elsewhere = await addProject("Count the pears");
  for (const to of [{}, { project: elsewhere }]) {
    const calls = [read({ name: file }), { name: "read_request", args: { id } }];
    await say("Read it", {}, { to, calls });
    expect(sentTo("Read it")[1]).toContain("There are none");
    expect(lastAnswer()).not.toContain("count.csv");
  }
  expect(await sentFiles(elsewhere)).toEqual([]);
  await say("Read it", {}, { to: { project }, calls: [read({ name: secret })] });
  expect(lastAnswer()).toContain("There are none");
  for (const [one, wanted] of [[elsewhere, file], [project, secret], [project, "attached/"]]) {
    const response = await app.request(`${ORIGIN}/api/projects/${one}/file?${new URLSearchParams({ file: wanted! })}`);
    expect(response.status).toBe(404);
  }

  // It moves with its conversation.
  await put(`/api/chats/${id}/project`, { project: elsewhere });
  expect(await sentFiles(project)).toEqual([]);
  expect(await sentFiles(elsewhere)).toMatchObject([{ file, chatId: id }]);
});

test("what was attached on the days before can be opened and passed on", { tags: ["CHAT-16", "FILE-4"] }, async () => {
  addExpert("stock", "Stock");
  const to = { ongoing: true };
  const nextDay = () => vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 24 * 60 * 60_000 });
  const first = await say("Read this", { "count.csv": csv(96) }, { to });

  // The file of today has the same name.
  nextDay();
  const compare = [read({ name: "count (2).csv" }), ask(MANAGER, "stock", { files: ["count (2).csv"] })];
  await say("Compare them", { "count.csv": csv(120) }, { to, calls: compare });
  const [asked, opened] = sentTo("Compare them");
  expect(asked).toMatch(/Files that were attached then:.*count \(2\)\.csv.*Compare them.*name=\\"count\.csv/);
  expect(opened).toContain("Boxes: 96");
  expect(await messagesOf(await requestTo("stock"))).toMatchObject([{ files: ["count (2).csv"] }, {}]);

  // The day after gets what was attached last. It finds the rest where it was said.
  nextDay();
  const look = { name: "read_request", args: { id: first } };
  await say("What was it at first?", {}, { to, calls: [look, look, read({ name: "count (2).csv" })] });
  const [told, , found, last] = sentTo("What was it at first?");
  expect(told).toContain('name=\\"count.csv');
  expect(told).not.toContain("count (2)");
  expect(found).toContain("count (2).csv");
  expect(found).not.toContain("count (3)");
  expect(last).toContain("Boxes: 96");
  // A conversation that isn't part of it has nothing of this.
  await say("Read it", {}, { calls: [look, read({ name: "count.csv" })] });
  expect(lastAnswer()).toContain("There are none");
});

test("keeps a file once until its last conversation is gone", { tags: ["FILE-5", "CHAT-9"] }, async () => {
  addExpert("stock", "Stock");
  const pdf = makePdf(["96 boxes"]);
  const id = await say("Have it checked", { "a.pdf": pdf }, { calls: [ask(MANAGER, "stock")] });
  const other = await say("Read", { "b.pdf": pdf, "c.txt": "Pears" });
  expect(contents()).toHaveLength(2);
  const request = await requestTo("stock");
  const isKept = () => contents().some((folder) => readFileSync(join(home, "attachments", folder, readdirSync(join(home, "attachments", folder))[0]!)).equals(pdf));
  // No SDK has a copy of its own. While they run, Windows doesn't let anybody read their databases.
  await host.stop();
  const copies = (readdirSync(home, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(join(entry.parentPath, entry.name)))
    .filter((bytes) => bytes.includes(pdf) || bytes.includes(pdf.toString("base64")));
  expect(copies).toHaveLength(1);
  await start();

  const remove = (chat: string) => app.request(`${ORIGIN}/api/chats/${chat}`, { method: "DELETE" });
  await remove(id);
  await remove(other);
  expect(contents()).toHaveLength(1);
  expect(isKept()).toBe(true);
  await remove(request);
  expect(contents()).toEqual([]);

  // What is left when the app ends in between goes with the next start.
  const left = write("attachments/abc/file.txt", "Pears");
  await restartWith({ words: ["ok"] });
  expect(existsSync(left)).toBe(false);
});

test("an expert opens its files in place, but no others", { tags: ["FILE-6", "SAFE-6"] }, async () => {
  addExpert("stock", "Stock");
  const content = csv(96);
  const find: Call = { by: STOCK, ...findIn(content) };
  await say("Read", { "a.csv": content }, { to: { expert: "stock" }, calls: [find] });
  expect(sentTo(STOCK)[0]).toContain(JSON.stringify(placeOf(content)).slice(1, -1));
  expect(lastAnswer()).toContain("Boxes: 96");

  const other = await say("Look", {}, { to: { expert: "stock" }, calls: [find] });
  expect(lastAnswer()).not.toContain("Boxes: 96");
  await say("Look", {}, { id: other, calls: [read({ name: "a.csv" }, STOCK)] });
  expect(lastAnswer()).toContain("There are none");
});

test("a file is open to an expert at once, also in a conversation that is open", { tags: ["FILE-6"] }, async () => {
  addExpert("stock", "Stock");
  const content = csv(96);
  const find: Call = { by: "Count this", ...findIn(content) };
  const id = await say("Hello", {}, { to: { expert: "stock" }, calls: [find] });
  await send(id, "Count this", { "a.csv": content });
  await settle();
  expect(lastAnswer()).toContain("Boxes: 96");
});
