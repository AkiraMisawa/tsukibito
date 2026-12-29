import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { ChatSummary } from "../shared/chat.ts";
import { findReplies, type NoteRef, type ReplyNotes } from "../shared/notes.ts";
import type { Call } from "./fake-azure.ts";
import { addExpert, write } from "./folders.ts";
import { app, azure, createChat, FIRST, get, home, ORIGIN, post, put, restartWith, settle, watchUntil } from "./harness.ts";

const MANAGER = "Like the manager of an entertainer";
const STOCK = "Instructions for stock";

const path = (file: string) => join(home, "experts", "stock", file);
const read = (file: string) => readFileSync(path(file), "utf8").trimEnd();
const view = (file: string, by = STOCK): Call => ({ by, name: "view", args: { path: path(file) } });
const create = (file: string, text: string): Call => ({
  ...{ by: STOCK, name: "create", args: { path: path(file), file_text: text } },
});
const edit = (file: string, old_str: string, new_str: string): Call => ({
  ...{ by: STOCK, name: "edit", args: { path: path(file), old_str, new_str } },
});
const ref = (file: string, title: string): NoteRef => ({ expert: "stock", file, title });
const FACTS = ref("knowledge/facts.md", "facts");
const SKILL = ref("skills/count/SKILL.md", "count");

const remove = (path: string) => app.request(ORIGIN + path, { method: "DELETE", headers: { origin: ORIGIN } });
const say = (id: string, text: string) => post(`/api/chats/${id}/messages`, { text, model: FIRST });

async function chatWith(find: (chat: ChatSummary) => boolean): Promise<ChatSummary> {
  return (await get<ChatSummary[]>("/api/chats")).find(find)!;
}

const notesOf = async (id: string) => (await chatWith((chat) => chat.id === id)).notes;

/** Lets an expert write something, or not, and waits for the end of the reply. */
async function decide(id: string, ...decisions: ("once" | "deny")[]): Promise<void> {
  for (const decision of decisions) {
    const { approvals } = await watchUntil(id, ({ approvals }) => approvals.length > 0);
    await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision });
    await watchUntil(id, (state) => state.approvals[0]?.id !== approvals[0]!.id);
  }
  await settle();
}

test("tells which knowledge was read for a reply, without a word to the model", { tags: ["KNOW-7", "TOKEN-2"] }, async () => {
  addExpert("stock", "Stock");
  const asked = { expert: "stock", title: "Count the apples", message: "How many?" };
  const skill = { by: STOCK, name: "skill", args: { skill: "count" } };
  const files = ["knowledge/facts.md", "knowledge/index.md", "EXPERT.md", "knowledge/facts.md"];
  await restartWith({
    words: ["Three"],
    calls: [
      { by: MANAGER, name: "read_knowledge", args: { expert: "stock", file: "facts.md" } },
      { by: MANAGER, name: "ask_expert", args: asked },
      ...[skill, ...files.map((file) => view(file))],
    ],
  });
  const id = await createChat();
  await say(id, "Count");
  await settle();
  const { id: request } = await chatWith((chat) => chat.request?.expert === "stock");
  expect(await notesOf(request)).toEqual<ReplyNotes[]>([{ reply: 1, used: [SKILL, FACTS], learnt: [] }]);
  expect(await notesOf(id)).toEqual<ReplyNotes[]>([{ reply: 1, used: [FACTS], learnt: [] }]);

  // The answer names its reply, for the conversation that shows it. A restart loses nothing of it.
  const answer = { id: request, text: "Three", reply: 1 };
  expect((await watchUntil(id, () => true)).queue).toMatchObject([{ results: [answer] }]);
  await restartWith({ words: ["ok"] });
  await say(id, "Thanks");
  const { messages } = await watchUntil(id, ({ running, messages }) => !running && messages.length > 3);
  expect(messages.findLast(({ role }) => role === "user")!.results).toMatchObject([answer]);
  expect(await notesOf(request)).toHaveLength(1);
  expect(await notesOf(id)).toHaveLength(1);
  expect(JSON.stringify(azure.requests)).not.toContain("skills/count/SKILL.md");

  await remove(`/api/chats/${request}`);
  expect(readFileSync(join(home, "notes.json"), "utf8")).not.toContain(request);
});

test("tells what an expert has learnt, and the user can take it back", { tags: ["KNOW-8"] }, async () => {
  addExpert("stock", "Stock");
  const index = read("knowledge/index.md");
  const pears = "# Pears come in bags\n\nSeven to a bag";
  await restartWith({
    words: ["Noted"],
    calls: [
      create("knowledge/pears.md", pears),
      edit("knowledge/index.md", "about stock", "about stock\n- [pears](pears.md)"),
      create("knowledge/plums.md", "Plums"),
      edit("knowledge/facts.md", "Body", "Text"),
    ],
  });
  const id = await createChat({ expert: "stock" });
  await say(id, "Note it");
  await decide(id, "once", "once", "deny", "once");
  // The index only names the others, and what the user has declined isn't there.
  const learnt = [ref("knowledge/pears.md", "Pears come in bags"), FACTS];
  expect(await notesOf(id)).toMatchObject([{ reply: 1, learnt }]);

  const undo = () => remove(`/api/chats/${id}/notes/1`);
  write("experts/stock/knowledge/facts.md", "Written by hand");
  const refused = await undo();
  expect(refused.status).toBe(409);
  expect(await refused.json()).toEqual({ error: { code: "notes-changed", detail: "knowledge/facts.md" } });
  expect(existsSync(path("knowledge/pears.md"))).toBe(true);

  write("experts/stock/knowledge/facts.md", "Text of the facts about stock\n");
  expect((await undo()).status).toBe(204);
  expect(existsSync(path("knowledge/pears.md"))).toBe(false);
  expect(read("knowledge/index.md")).toBe(index);
  expect(read("knowledge/facts.md")).toBe("Body of the facts about stock");
  expect(await notesOf(id)).toMatchObject([{ learnt, undone: true }]);
  expect((await undo()).status).toBe(400);
});

test("tells of the index if nothing else has changed, and puts back what was deleted since", { tags: ["KNOW-8"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["Noted"], calls: [edit("knowledge/index.md", "facts about stock", "all facts")] });
  const id = await createChat({ expert: "stock" });
  await say(id, "Make it shorter");
  await decide(id, "once");
  expect(await notesOf(id)).toMatchObject([{ learnt: [ref("knowledge/index.md", "index")] }]);
  expect((await remove(`/api/chats/${id}/notes/1`)).status).toBe(204);
  expect(read("knowledge/index.md")).toContain("facts about stock");
});

test("finds the replies of a thread that someone else has taken over", { tags: ["KNOW-7", "THREAD-7"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  const facts = path("knowledge/facts.md").replace("stock", "sales");
  const viewSales = { by: "Instructions for sales", name: "view", args: { path: facts } };
  await restartWith({ words: ["ok"], calls: [view("knowledge/facts.md"), viewSales] });
  const project = (await (await post("/api/projects", { name: "Move the stock" })).json()).id;
  const before = await createChat({ expert: "stock", project });
  await say(before, "Count");
  await settle();
  await say(before, "Count again");
  await settle();
  const { id: after } = await (await put(`/api/chats/${before}/lead`, { expert: "sales" })).json();
  await say(after, "Go on");
  await settle();
  const state = await watchUntil(after, () => true);
  const messages = [...state.before, ...state.messages];
  const replies = findReplies(messages, after);
  const ends = messages.flatMap(({ id, text }) => (replies.has(id) ? { text, ...replies.get(id)! } : []));
  expect(ends).toEqual([
    { text: "ok", chat: before, reply: 1 },
    { text: "ok", chat: before, reply: 2 },
    { text: "ok", chat: after, reply: 1 },
  ]);
  expect(await notesOf(before)).toMatchObject([{ reply: 1, used: [FACTS] }]);
  expect(await notesOf(after)).toMatchObject([{ reply: 1, used: [{ expert: "sales" }] }]);
});
