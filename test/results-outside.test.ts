import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import type { ChatState, ChatSummary } from "../shared/chat.ts";
import { projectLink } from "../shared/places.ts";
import { OUTSIDE, type FileVersion, type Project, type ProjectFile, type ShownFile } from "../shared/projects.ts";
import type { Call } from "./fake-azure.ts";
import { addExpert, write } from "./folders.ts";
import {
  app,
  azure,
  createChat,
  FIRST,
  get,
  home,
  ORIGIN,
  patch,
  post,
  put,
  restartWith,
  settle,
  toolResults,
  watchUntil,
} from "./harness.ts";

// Results of conversations that belong to no project. Everything else about files is the same as in one,
// see projects.test.ts.

const MANAGER = "ask_expert";
const STOCK = "Instructions for stock";
const GAPS = "Shelf,Gap\nWest,4\nEast,7\n";

const call = (by: string, name: string, args: object = {}): Call => ({ by, name, args });
const save = (by: string, args: object) => call(by, "save_result", args);

const files = (id = OUTSIDE) => get<ProjectFile[]>(`/api/projects/${id}/files`);
const about = (what: string, file: string) => `/api/projects/${OUTSIDE}/${what}?${new URLSearchParams({ file })}`;
const send = (method: string, path: string) => app.request(ORIGIN + path, { method });

/** Has a conversation do these calls, with tsukibito or an expert. Returns it with what it is then. */
async function run(calls: Call[], options: object = {}): Promise<ChatState & { id: string }> {
  await restartWith({ words: ["ok"], calls });
  const id = await createChat(options);
  await post(`/api/chats/${id}/messages`, { text: "Go", model: FIRST });
  await settle();
  return { id, ...(await watchUntil(id, ({ running, messages }) => !running && messages.length > 1)) };
}

const savedIn = ({ messages }: ChatState) => messages.flatMap(({ saved }) => saved ?? []);

beforeEach(() => {
  addExpert("stock", "Stock");
});

test("a result outlives its conversation, and others outside of projects go on with it", { tags: ["PROJ-73"] }, async () => {
  const first = await run([save(STOCK, { name: "gaps.csv", content: GAPS })], { expert: "stock" });
  expect(first.approvals).toEqual([]);
  expect(savedIn(first)).toEqual([{ file: "files/gaps.csv", version: 1, outside: true }]);
  expect(await files()).toEqual([
    expect.objectContaining({ file: "files/gaps.csv", version: 1, expert: "stock", chatId: first.id }),
  ]);
  await send("DELETE", `/api/chats/${first.id}`);
  expect(await files()).toHaveLength(1);

  const second = await run([
    call(MANAGER, "read_results"),
    call(MANAGER, "read_results", { file: "files/gaps.csv" }),
    save(MANAGER, { name: "gaps.csv", content: "No gaps" }),
    save(MANAGER, { name: "gaps.csv", part: "East,7", content: "East,0" }),
    save(MANAGER, { name: "gaps.md", content: "# Gaps of the week\n\n![Gaps](gaps.csv)\n\n![None](gone.csv)" }),
  ]);
  const [list, text, refused, , noted] = toolResults();
  expect(list).toMatch(/^- files\/gaps\.csv: \d{4}-\d\d-\d\d$/);
  expect(text).toBe(GAPS);
  expect(refused).toContain("Read it first");
  expect(noted).toContain("gone.csv");
  expect(savedIn(second).map(({ file, version }) => `${file} ${version}`)).toEqual(["files/gaps.csv 2", "files/gaps.md 1"]);
  const versions = await get<FileVersion[]>(about("versions", "files/gaps.csv"));
  expect(versions.map(({ version, expert }) => [version, expert])).toEqual([[2, null], [1, "stock"]]);
  expect((await get<ShownFile>(about("file", "files/gaps.csv"))).text).toContain("East,0");
});

test("the list says what a result is about, and can be searched", { tags: ["PROJ-73"] }, async () => {
  write("outside/files/week-52.md", "# Gaps of the week\n");
  write("outside/files/pears.csv", GAPS);
  await run([
    call(STOCK, "read_results"),
    call(STOCK, "read_results", { words: "GAPS week" }),
    call(STOCK, "read_results", { words: "figs" }),
    // An expert can also open it like any other file, such as to calculate with it.
    call(STOCK, "view", { path: join(home, "outside", "files", "pears.csv") }),
  ], { expert: "stock" });
  const [all, found, none, opened] = toolResults();
  expect(all).toContain(`In ${join(home, "outside")}, newest first:\n- files/`);
  expect(all!.split("\n")).toHaveLength(3);
  expect(found).toContain("- files/week-52.md: Gaps of the week, ");
  expect(found).not.toContain("pears.csv");
  expect(none).toBe("Nothing found");
  expect(opened).toContain("East,7");
});

test("tsukibito hears of what an expert has kept outside, and the user sees it there", { tags: ["PROJ-73"] }, async () => {
  const ask = call(MANAGER, "ask_expert", { expert: "stock", title: "Count", message: "Please count" });
  const { id } = await run([ask, save(STOCK, { name: "gaps.csv", content: GAPS })]);
  await post(`/api/chats/${id}/messages`, { text: "And now?", model: FIRST });
  await settle();
  // After a restart, it is read from what was sent to the model.
  await restartWith({ words: ["ok"] });
  const { messages } = await watchUntil(id, () => true);
  expect(messages.flatMap(({ results = [] }) => results)).toMatchObject([
    { title: "Count", files: [{ file: "files/gaps.csv", version: 1, outside: true }] },
  ]);
});

test("projects and the place outside of them don't see each other's files", { tags: ["PROJ-73", "OP-15"] }, async () => {
  write("outside/files/gaps.csv", GAPS);
  const { id: project } = await (await post("/api/projects", { name: "Move" })).json();
  const read = call(MANAGER, "read_request", { id: projectLink(OUTSIDE, "files", "files/gaps.csv") });
  await run([read], { project });
  expect(toolResults()[0]).toContain("It belongs to no project");
  expect(JSON.stringify(azure.requests.map(({ body }) => body))).not.toMatch(/save_result|read_results/);
  expect(await files(project)).toEqual([]);

  await run([read, save(MANAGER, { name: "../PROJECT.md", content: "x" })]);
  const [text, refused] = toolResults();
  expect(text).toBe(GAPS);
  expect(refused).toContain("can't be the name");
});

test("the place outside of projects is no project", { tags: ["PROJ-73"] }, async () => {
  write("outside/files/gaps.csv", GAPS);
  const path = `/api/projects/${OUTSIDE}`;
  expect(await get<Project[]>("/api/projects")).toEqual([]);
  expect((await send("DELETE", path)).status).toBe(404);
  expect((await patch(path, { name: "Move" })).status).toBe(404);
  expect((await put(`${path}/state`, { state: "paused" })).status).toBe(404);
  expect((await post("/api/chats", { model: FIRST, project: OUTSIDE })).status).toBe(404);
  expect(await files()).toHaveLength(1);
  const chats = await get<ChatSummary[]>("/api/chats");
  expect(chats).toEqual([]);
});

test("tsukibito shows a result that belongs to no project", { tags: ["OP-12", "PROJ-73"] }, async () => {
  write("outside/files/gaps.md", "# Gaps of the week\n\nThe shelf in the west");
  const { id: project } = await (await post("/api/projects", { name: "Move" })).json();
  const link = projectLink(OUTSIDE, "files", "files/gaps.md");
  expect(link).toBe("#results/gaps.md");
  const show = (what: string) => call(MANAGER, "show_beside", { what, asked: true });
  await run([show("the west"), show(link), show("#results/files/gaps.md"), show("#results/gone.md"), show("#results")]);
  const [byWords, byLink, byPath, gone, all] = toolResults();
  for (const found of [byWords, byLink, byPath]) expect(found).toContain(`${link} | file | Gaps of the week`);
  expect(gone).toContain("There is no such result");
  expect(all).toContain("#results | page");
  await run([show("the west")], { project });
  expect(toolResults()[0]).toContain("Nothing was opened");
});
