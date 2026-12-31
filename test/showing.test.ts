import { utimesSync } from "node:fs";
import { beforeEach, expect, test } from "vitest";
import type { ChatState, ChatSummary } from "../shared/chat.ts";
import { expertLink, projectLink } from "../shared/places.ts";
import type { Shown } from "../shared/shown.ts";
import type { TaskView } from "../shared/tasks.ts";
import { addExpert, write } from "./folders.ts";
import { azure, createChat, FIRST, get, host, post, put, restartWith, settle, watchUntil } from "./harness.ts";
import { JAPANESE_SHOWN } from "./multilingual.ts";

// What tsukibito shows of the app because the user wants to see it.

let move: string;

const addProject = async (name: string, more: object = {}): Promise<string> =>
  (await (await post("/api/projects", { name, ...more })).json()).id;

/** Writes a file of a project that was changed at noon some days ago, or `minutes` later. Returns its link. */
function addFile(project: string, name: string, text: string, days: number, minutes = 0): string {
  const time = new Date();
  time.setDate(time.getDate() - days);
  time.setHours(12, minutes, 0, 0);
  utimesSync(write(`projects/${project}/files/${name}`, text), time, time);
  return projectLink(project, "files", `files/${name}`);
}

/** Has an expert answer a request with this title. Returns its id. */
async function addRequest(title: string, more: object = {}): Promise<string> {
  const id = await createChat({ expert: "stock", ...more });
  await post(`/api/chats/${id}/messages`, { text: "Hello", model: FIRST });
  await settle();
  await put(`/api/chats/${id}/title`, { title });
  return id;
}

async function addTask(title: string): Promise<string> {
  const task = { title, minutes: 60, asker: "Mara", due: null, dueTime: null, start: null, day: null, source: "", project: null };
  await post("/api/tasks", task);
  return (await get<TaskView>("/api/tasks")).tasks.at(-1)!.id;
}

/** What the app finds for a conversation of tsukibito, outside of projects unless one is given */
async function find(what: string, project?: string): Promise<Shown> {
  const agent = await host.agent;
  return agent.show(await createChat(project ? { project } : {}), { what, asked: true });
}
const links = ({ thing, others }: Shown) => [thing, ...others].map(({ link }) => link);

beforeEach(async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["ok"] });
  move = await addProject("Move the stock");
});

test("words from a name or what is in it find it, the newest first", { tags: ["OP-12", "OP-13"] }, async () => {
  const old = addFile(move, "december.md", "# Pears in December\n\nThere are 4 crates", 3);
  const recent = addFile(move, "january.md", "# Pears in January\n\nThere are 5 crates", 1);
  addFile(move, "apples.csv", "Shelf,Boxes\nWest,9\n", 0);
  const both = await find("pears");
  expect(both.thing).toMatchObject({ link: recent, kind: "file", title: "Pears in January" });
  expect(links(both)).toEqual([recent, old]);
  // Full-width letters are the same, and the words can be anywhere in it.
  expect(links(await find("ＤＥＣＥＭＢＥＲ pears"))[0]).toBe(old);
  expect(links(await find("4 crates"))).toEqual([old]);
  // A name counts more than the text.
  addFile(move, "crates.md", "# Crates\n\nMade of wood", 9);
  expect((await find("crates")).thing.title).toBe("Crates");
});

test("requests, tasks and notes are found as well, and a result comes before the request for it", { tags: ["OP-12", "OP-13"] }, async () => {
  const request = await addRequest("Count the plums", { project: move });
  const task = await addTask("Tell Mara about the plums");
  const minutes = 60 * (new Date().getHours() - 12) + new Date().getMinutes();
  const file = addFile(move, "plums.md", "# Plums by shelf", 0, minutes);
  const note = expertLink("stock", "knowledge", "knowledge/facts.md");
  const [first, ...others] = links(await find("plums"));
  expect(first).toBe(file);
  expect(others.sort()).toEqual([`#${request}`, `#tasks/list/${task}`].sort());
  expect((await find("Mara")).thing).toMatchObject({ link: `#tasks/list/${task}`, kind: "task" });
  expect((await find("facts body")).thing).toMatchObject({ link: note, kind: "note", by: "stock" });
  expect((await find(request.slice(-8))).thing).toMatchObject({ link: `#${request}`, kind: "request", by: "stock" });
});

test("words that say little find nothing by themselves", { tags: ["OP-12", "OP-13"] }, async () => {
  const pears = addFile(move, "pears.md", "# The pears of the west", 3);
  addFile(move, "apples.md", "# The apples of the east", 0);
  expect(links(await find("the crate of pears"))).toEqual([pears]);
  await expect(find("the crate of quinces")).rejects.toThrow("Nothing was opened");
  // Japanese has no spaces between words.
  const { title, asked, unknown } = JAPANESE_SHOWN;
  const other = addFile(move, "nashi.md", `# ${title}`, 5);
  expect(links(await find(asked))).toEqual([other]);
  await expect(find(unknown)).rejects.toThrow("Nothing was opened");
});

test("a conversation with tsukibito only comes up if nothing else fits as well", { tags: ["OP-12"] }, async () => {
  const talk = await createChat();
  await post(`/api/chats/${talk}/messages`, { text: "Show me the crates of plums", model: FIRST });
  await settle();
  expect((await find("crates of plums")).thing).toMatchObject({ link: `#${talk}`, kind: "talk" });
  const file = addFile(move, "wood.md", "# Wood\n\nFor 9 crates of plums", 3);
  expect(links(await find("crates of plums"))).toEqual([file]);
});

test("at most four others are named, and only what comes near the best", { tags: ["OP-13"] }, async () => {
  for (const day of [1, 2, 3, 4, 5, 6]) addFile(move, `figs-${day}.md`, `# Figs ${day}`, day);
  addFile(move, "list.md", "# Everything\n\nAlso figs", 0);
  const { thing, others } = await find("figs");
  expect([thing, ...others].map(({ title }) => title)).toEqual(["Figs 1", "Figs 2", "Figs 3", "Figs 4", "Figs 5"]);
  // A word that few have says more.
  expect((await find("figs 4")).thing.title).toBe("Figs 4");
});

test("a project shows only its own requests and files", { tags: ["OP-12"] }, async () => {
  const other = await addProject("Fruit");
  addFile(other, "pears.md", "# Pears elsewhere", 0);
  const own = addFile(move, "pears.md", "# Pears here", 5);
  expect(links(await find("pears", move))).toEqual([own]);
  await expect(find(projectLink(other, "files"), move)).rejects.toThrow("no such project");
  // What is put away isn't in the way outside of projects either.
  await put(`/api/projects/${move}/state`, { state: "archived" });
  expect((await find("pears")).thing.title).toBe("Pears elsewhere");
  expect((await find("pears")).others).toEqual([]);
});

test("an address opens a page, or what it names", { tags: ["OP-12"] }, async () => {
  addFile(move, "pears.md", "# Pears", 0);
  expect((await find("#usage")).thing).toEqual({ link: "#usage", kind: "page", title: "" });
  expect((await find("#day/2027-01-14")).thing.link).toBe("#day/2027-01-14");
  expect((await find("#expert/stock/knowledge")).thing.kind).toBe("page");
  // Models leave the slash in the path of a file as it is.
  const { thing } = await find(`#project/${move}/files/files/pears.md`);
  expect(thing).toMatchObject({ link: projectLink(move, "files", "files/pears.md"), title: "Pears" });
  for (const link of ["#", "#new-project", "#expert/stock", "#project/%"]) {
    await expect(find(link)).rejects.toThrow("is no page to show");
  }
  await expect(find("#expert/nobody/knowledge")).rejects.toThrow("no such expert");
  await expect(find("#tasks/list/none")).rejects.toThrow("no such task");
  await expect(find("#0123456789")).rejects.toThrow("no such conversation");
});

/** Has tsukibito show something, and returns what the conversation then has */
async function ask(args: object, text = "Show me the pears"): Promise<ChatState> {
  await restartWith({ words: ["Here."], calls: [{ name: "show_beside", args }] });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  return watchUntil(id, ({ running, messages }) => !running && messages.at(-1)?.text === "Here.");
}
const shownIn = ({ messages }: ChatState) => messages.flatMap(({ shown }) => shown ?? []);
/** What the model has heard of the call */
const heard = () => JSON.stringify(azure.requests.at(-1));

test("what opens stays in the conversation as a card, also after a restart", { tags: ["OP-14"] }, async () => {
  const link = addFile(move, "pears.md", "# Pears\n\nFour crates in the west", 0);
  const state = await ask({ what: "pears", asked: true });
  expect(shownIn(state)).toMatchObject([{ thing: { link, title: "Pears" }, others: [], opens: true }]);
  expect(heard()).toContain("It is open beside the conversation");
  // It costs no tokens for what the user sees anyway.
  expect(heard()).not.toContain("Four crates");
  const { id } = (await get<ChatSummary[]>("/api/chats"))[0]!;
  await restartWith({ words: ["ok"] });
  const again = await watchUntil(id, ({ messages }) => messages.length > 0);
  expect(shownIn(again)).toEqual(shownIn(state));
});

test("what the user hasn't asked to see only gets a card", { tags: ["OP-14"] }, async () => {
  addFile(move, "pears.md", "# Pears", 0);
  const state = await ask({ what: "pears", asked: false }, "How many pears are there?");
  expect(shownIn(state)).toMatchObject([{ opens: false }]);
  expect(heard()).toContain("The user sees a card that opens it");
});

test("nothing opens if nothing fits, and the model hears where the app has looked", { tags: ["OP-13"] }, async () => {
  const state = await ask({ what: "quinces", asked: true });
  expect(shownIn(state)).toEqual([]);
  expect(heard()).toContain("No file, request, task or note has any of these words");
});

test("only tsukibito can show something", { tags: ["OP-12"] }, async () => {
  await addRequest("Count");
  expect(heard()).toContain("finish_request");
  expect(heard()).not.toContain("show_beside");
});
