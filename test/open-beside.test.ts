import { beforeEach, expect, test } from "vitest";
import type { ChatSummary } from "../shared/chat.ts";
import { expertLink, projectLink } from "../shared/places.ts";
import type { TaskView } from "../shared/tasks.ts";
import { addExpert, write } from "./folders.ts";
import { azure, createChat, FIRST, get, post, restartWith, toolResults, watchUntil } from "./harness.ts";

// What tsukibito hears of what is open beside the conversation, which the user can call "this".

let move: string;

const addProject = async (name: string): Promise<string> => (await (await post("/api/projects", { name })).json()).id;

/** Sends a message to tsukibito and waits for the answer. Returns the conversation. */
async function say(text: string, more: object = {}, options: object = {}): Promise<string> {
  const id = await createChat(options);
  await post(`/api/chats/${id}/messages`, { text, model: FIRST, ...more });
  await watchUntil(id, ({ running, messages }) => !running && messages.length > 1);
  return id;
}

/** What tsukibito reads by these addresses, in turn */
async function read(links: string[], options: object = {}): Promise<string[]> {
  const calls = links.map((id) => ({ name: "read_request", args: { id } }));
  await restartWith({ words: ["ok"], calls });
  await say("What is this?", {}, options);
  return toolResults();
}

beforeEach(async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["ok"] });
  move = await addProject("Move the stock");
  write(`projects/${move}/files/pears.md`, "# Pears\n\nThere are 4 crates");
});

test("a message names what is open and what is selected there", { tags: ["OP-15"] }, async () => {
  const open = projectLink(move, "files", "files/pears.md");
  const parts = [{ open, title: "Pears" }];
  const first = await say("Why so few?", { parts });
  const sent = JSON.stringify(azure.requests.at(-1)!.body);
  expect(sent).toContain(JSON.stringify(`<open-beside at="${open}" title="Pears"/>\nWhy so few?`).slice(1, -1));
  expect(sent).not.toContain("4 crates");
  const { title } = (await get<ChatSummary[]>("/api/chats")).find(({ id }) => id === first)!;
  expect(title).toBe("Why so few?");

  const marked = [{ open: "#usage", title: "Usage", text: "Stock\t1.20" }];
  const second = await say("Why so much?", { parts: marked });
  await restartWith({ words: ["ok"] });
  const { messages } = await watchUntil(second, ({ messages }) => messages.length > 1);
  expect(messages[0]).toMatchObject({ text: "Why so much?", parts: marked });
});

test("tsukibito can read the open file, request, task or note", { tags: ["OP-15"] }, async () => {
  const request = await say("Count the figs", {}, { expert: "stock" });
  const task = { title: "Weigh the plums", minutes: 60, asker: "Mara", due: null, dueTime: null, start: null, day: null, source: "By Friday, please", project: null };
  await post("/api/tasks", task);
  const { id } = (await get<TaskView>("/api/tasks")).tasks[0]!;
  const links = [
    projectLink(move, "files", "files/pears.md"),
    `#${request}`,
    `#tasks/list/${id}`,
    expertLink("stock", "knowledge", "knowledge/facts.md"),
    "#usage",
  ];
  const [file, talk, known, note, page] = await read(links);
  expect(file).toBe("# Pears\n\nThere are 4 crates");
  expect(talk).toContain("Count the figs");
  expect(JSON.parse(known!)).toEqual({ id: expect.any(String), title: "Weigh the plums", asker: "Mara", minutes: 60, source: "By Friday, please" });
  expect(note).toContain("Body of the facts about stock");
  expect(page).toMatch(/^Failed: Only an expert, or list_more/);
});

test("in a project, it can't read the files of another one", { tags: ["OP-15"] }, async () => {
  const other = await addProject("Fruit");
  write(`projects/${other}/files/figs.md`, "# Figs");
  const links = [projectLink(move, "files", "files/pears.md"), projectLink(other, "files", "files/figs.md")];
  const [own, foreign] = await read(links, { project: move });
  expect(own).toContain("4 crates");
  expect(foreign).toBe("Failed: It belongs to another project");
});
