import { beforeEach, expect, test } from "vitest";
import type { AppChanges, Step } from "../server/appDesk.ts";
import type { ChatSummary, Message } from "../shared/chat.ts";
import { en } from "../shared/locales/en.ts";
import type { Term } from "../shared/glossary.ts";
import type { ProjectFile } from "../shared/projects.ts";
import type { Standards } from "../shared/standards.ts";
import type { TaskView } from "../shared/tasks.ts";
import type { Call } from "./fake-azure.ts";
import { addExpert, write } from "./folders.ts";
import { app, azure, createChat, FIRST, get, host, post, restartWith, settle, watchUntil } from "./harness.ts";

const MANAGER = "Like the manager of an entertainer";

/** What the screens can change, and tsukibito can't, or only in another way */
const CLOSED = {
  "Decides who may do what, or where data goes": [
    "PUT /api/settings/file",
    "POST /api/accounts/sign-in",
    "POST /api/accounts/:id/use",
    "DELETE /api/accounts/:id",
    "POST /api/permissions",
    "DELETE /api/permissions",
    "POST /api/permissions/asked",
    "DELETE /api/permissions/asked",
    "POST /api/secrets/:id",
  ],
  "Is an answer of the user on a card, or goes to others in their name": [
    "POST /api/improvements/:id",
    "POST /api/checkups/:place",
    "POST /api/chats/:id/approvals/:approvalId",
    "POST /api/chats/:id/approvals/:approvalId/words",
    "POST /api/chats/:id/inquiry",
    "DELETE /api/chats/:id/inquiry/:inquiryId",
    "POST /api/chats/:id/conditions/:condition/evidence",
    "POST /api/chats/:id/merge",
    "POST /api/chats/:id/offer",
    "POST /api/chats/:id/stopped-steps",
    "POST /api/reviews/:id/send",
  ],
  "Is a step of its own of tsukibito": [
    "PATCH /api/settings",
    "PUT /api/projects/:id/state",
    "DELETE /api/projects/:id",
    "PUT /api/triggers/:id",
    "DELETE /api/triggers/:id",
    "POST /api/triggers/:id/run",
    "POST /api/triggers/pause",
    "POST /api/tasks/days-off",
    "DELETE /api/chats/:id",
    "POST /api/chats/:id/finish",
    "PUT /api/chats/:id/tidied",
    "PUT /api/chats/:id/title",
  ],
  "Is in another tool of tsukibito": [
    "POST /api/tasks",
    "PATCH /api/tasks/:id",
    "DELETE /api/tasks/:id",
    "POST /api/tasks/helpers",
    "POST /api/triggers",
    "POST /api/chats",
    "POST /api/chats/:id/messages",
    "POST /api/chats/:id/replies",
    "POST /api/chats/:id/stop",
    "PUT /api/chats/:id/on-comments",
    "POST /api/chats/:id/browser",
    "POST /api/projects/:id/corrections",
  ],
  "Takes something back that the screen has just shown": [
    "POST /api/tasks/undo",
    "POST /api/operations/undo",
    "POST /api/projects/:id/take-back",
    "POST /api/projects/:id/corrections/undo",
    "DELETE /api/chats/:id/notes/:reply",
    "DELETE /api/chats/:id/queue/:messageId",
  ],
  "Sends what only the screen has, such as a file or a recording": [
    "PUT /api/projects/:id/files",
    "PUT /api/projects/:id/spreadsheet",
    "PUT /api/hand-over",
    "POST /api/speech/begin",
    "POST /api/speech",
    "POST /api/chats/:id/title-suggestion",
    "POST /api/chats/:id/browser/pick",
  ],
  "Belongs to the work of an expert, who hears of it from the user in the conversation": [
    "POST /api/chats/:id/conditions",
    "PUT /api/chats/:id/conditions/:condition",
    "DELETE /api/chats/:id/conditions/:condition",
    "DELETE /api/chats/:id/line-notes/:note",
  ],
  "Changes nothing, and only the screen needs it": ["POST /api/chats/:id/named-files"],
  "Would break off the reply that does it": ["POST /api/projects/:id/restart"],
};

/** What the user was asked, one after the other */
let asked: AppChanges[];
let agrees: boolean;

beforeEach(() => {
  asked = [];
  agrees = true;
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
});

/** Has tsukibito do things, such as ["POST /api/glossary", { write: "pear" }]. */
async function take(things: [to: string, value?: object | string][], project?: string) {
  const { appDesk } = await host.agent;
  const steps = things.map(([to, value]): Step => {
    return { do: "more", to, value: typeof value === "object" ? JSON.stringify(value) : value };
  });
  return appDesk.take(steps, { project, model: FIRST }, async (changes) => {
    asked.push(changes);
    return agrees;
  });
}

const catalogue = async (to?: string) => {
  const { text } = await (await host.agent).appDesk.take([{ do: "list_more", to }], { project: undefined, model: FIRST }, () => Promise.reject());
  return text;
};
const terms = async () => (await get<Term[]>("/api/glossary")).map(({ write }) => write);
const standards = async () => (await get<Standards>("/api/standards")).standards.filter(({ source }) => source === "own");
const add = async (path: string, draft: object): Promise<string> => (await (await post(path, draft)).json()).id;
const addProject = (name: string) => add("/api/projects", { name });
const pear = { write: "Conference pear", heard: ["conference pair"], origin: "own" };

test("tsukibito can do each thing that the screens can do, or somebody has decided that it can't", { tags: ["OP-8"] }, async () => {
  const known = (await catalogue()).split("\n");
  const changing = new Set(app.routes.filter(({ method }) => !["ALL", "GET"].includes(method)).map(({ method, path }) => `${method} ${path}`));
  const isOpen = (route: string) => known.some((line) => /^\w+ [^ ?]+/.exec(line)?.[0] === route);
  const closed = Object.values(CLOSED).flat();
  // Mark a new route with byTalk() in server/app.ts, or put it above with the reason.
  expect([...changing].filter((route) => !isOpen(route) && !closed.includes(route))).toEqual([]);
  // What is above and open, or gone, is out of date.
  expect(closed.filter((route) => isOpen(route) || !changing.has(route))).toEqual([]);
});

test("tsukibito finds what it can do by a word", { tags: ["OP-8"] }, async () => {
  const all = await catalogue();
  const about = (await catalogue("glossary")).split("\n").slice(1);
  expect(about.map((line) => line.split(" ", 2).join(" "))).toEqual(["GET /api/glossary", "POST /api/glossary", "DELETE /api/glossary"]);
  for (const line of about) expect(all).toContain(line);
  // Without a hit, it gets everything, and learns who can do what isn't there.
  const [note, ...rest] = (await catalogue("holiday")).split("\n");
  expect(note).toBe('Nothing here has "holiday" in it. What isn\'t below either is up to the user: link the page of the app');
  expect(rest.join("\n")).toBe(all);
  await expect(take([["glossary", pear]])).rejects.toThrow(`"glossary" isn't among what list_more has\nDo you mean one of these?\n${about[0]}`);
});

test("the user can read everything that a card says", { tags: ["OP-8"] }, async () => {
  const fields = [...(await catalogue()).matchAll(/[{,(] ?(\w+)\??: |[?&](\w+)=/g)].map(([, sent, asked]) => sent ?? asked!);
  const unnamed = new Set(fields.filter((field) => !(field in en.operations.given)));
  // Only the app needs the time. The others are parts of what is attached, and of a month to look at.
  expect([...unnamed].sort()).toEqual(["at", "change", "data", "gone", "lines", "month", "note", "open", "page", "sheet", "title", "updatedAt"]);
  // What nothing is called by any more
  expect(Object.keys(en.operations.given).filter((name) => !fields.includes(name))).toEqual([]);
  const known = await catalogue();
  expect(Object.values(en.operations.actions).filter((name) => !known.includes(`| ${name}`))).toEqual([]);
});

test("the user agrees before something else is done in the app", { tags: ["OP-8", "OP-9"] }, async () => {
  const draft = { name: "Safe code", items: ["No passwords"], repositories: null };
  agrees = false;
  await expect(take([["POST /api/standards", draft]])).rejects.toThrow("The user declined");
  expect(await standards()).toEqual([]);

  agrees = true;
  const { text, actions } = await take([["POST /api/standards", draft]]);
  expect(text).toContain("Done: Add a standard for reviews");
  expect(actions).toEqual([{ action: "add_standard", about: [], given: draft }]);
  expect(asked).toEqual([{ edits: [], actions }, { edits: [], actions }]);
  expect(await standards()).toMatchObject([draft]);

  // Found by words of its name
  await take([["DELETE /api/standards/safe code"]]);
  expect(asked.at(-1)!.actions).toEqual([{ action: "remove_standard", about: ["Safe code"], given: {} }]);
  expect(await standards()).toEqual([]);
});

test("the card says names instead of ids", { tags: ["OP-8"] }, async () => {
  const none = { asker: "", due: null, dueTime: null, start: null, day: null, project: null, source: "" };
  const id = await add("/api/tasks", { title: "Count the pears", minutes: 30, ...none });
  await take([[`post /api/tasks/pears/help`, { expert: "Sales", starts: false }]]);
  expect(asked[0]!.actions).toEqual([{ action: "give_task", about: ["Count the pears"], given: { expert: "Sales", starts: false } }]);
  const { tasks } = await get<TaskView>("/api/tasks");
  expect(tasks).toMatchObject([{ id, help: { request: expect.any(String) } }]);
  expect((await get<ChatSummary[]>("/api/chats")).find((chat) => chat.id === tasks[0]!.help!.request)).toMatchObject({ request: { expert: "sales" } });
});

test("nothing is asked if something is wrong, and tsukibito learns what", { tags: ["OP-8"] }, async () => {
  const project = await addProject("Move");
  const wrong: [string, object | string | undefined, string][] = [
    ["POST /api/glossary", { write: "pear" }, "heard"],
    ["POST /api/glossary", "pear", "`value` has to be a JSON object"],
    ["POST /api/glossary", undefined, "write"],
    ["DELETE /api/standards/Fast code", undefined, 'No standard has the words "Fast code"'],
    ["PUT /api/chats/pears/project", { project: "Move" }, 'No request has the words "pears"'],
    [`DELETE /api/projects/${project}/file`, undefined, "The address needs ?file="],
    // What only the user can do, and what there isn't
    ["POST /api/permissions", { kind: "site", target: "example.com" }, "isn't among what list_more has"],
    ["PUT /api/settings/file", {}, "isn't among what list_more has"],
    ["POST https://example.com/api/glossary", pear, "isn't among what list_more has"],
    ["Add a term", pear, "isn't among what list_more has"],
  ];
  for (const [to, value, reason] of wrong) {
    await expect(take([["POST /api/glossary", pear], [to, value]]), to).rejects.toThrow(reason);
  }
  expect(asked).toEqual([]);
  expect(await terms()).not.toContain(pear.write);
});

test("tsukibito looks up without a question what the screens show", { tags: ["OP-10"] }, async () => {
  await post("/api/glossary", pear);
  const { text, actions } = await take([["GET /api/glossary"], ["GET /api/standards"]]);
  expect(text).toContain("conference pair");
  expect(text).toContain('"standards"');
  expect(actions).toEqual([]);
  expect(asked).toEqual([]);
  await expect(take([["GET /api/usage"]])).rejects.toThrow("The address needs ?month=");
  expect((await take([["GET /api/usage?month=2027-01"]])).text).toContain('"records"');

  // Only as much as a model can use
  const project = await addProject("Move");
  for (const index of Array.from({ length: 200 }).keys()) write(`projects/${project}/memory/${"x".repeat(100)}-${index}.md`, "Pears");
  expect((await take([[`GET /api/projects/${project}/files`]])).text).toMatch(/\[\d+ more characters\]$/);
});

test("what comes after something that fails isn't done", { tags: ["OP-9"] }, async () => {
  const project = await addProject("Move");
  const missing: [string] = [`DELETE /api/projects/${project}/file?file=files/pears.csv`];
  await expect(take([missing, ["POST /api/glossary", pear]])).rejects.toThrow(
    "This one failed, and nothing after it was done: Delete a file of a project",
  );
  expect(await terms()).not.toContain(pear.write);

  const { text, actions } = await take([["POST /api/glossary", pear], missing, ["DELETE /api/glossary", { write: pear.write }]]);
  expect(text).toContain("nothing after it was done");
  expect(actions.map(({ action }) => action)).toEqual(["add_term"]);
  expect(await terms()).toContain(pear.write);
});

test("in a project, tsukibito reaches no other project and none of its requests", { tags: ["OP-8"] }, async () => {
  const [move, fruit] = [await addProject("Move"), await addProject("Fruit")];
  for (const id of [move, fruit]) write(`projects/${id}/files/pears.md`, "Many");
  await expect(take([["DELETE /api/projects/Fruit/file?file=files/pears.md"]], move)).rejects.toThrow('No project has the words "Fruit"');
  await expect(take([[`GET /api/projects/${fruit}/files`]], move)).rejects.toThrow("No project");
  const outside = await createChat({ expert: "stock" });
  await post(`/api/chats/${outside}/messages`, { text: "Count the pears", model: FIRST });
  await settle();
  await expect(take([[`GET /api/chats/${outside}/judged-steps`]], move)).rejects.toThrow("No request");

  await take([[`DELETE /api/projects/Move/file?file=files/pears.md`]], move);
  expect(asked.at(-1)!.actions).toEqual([{ action: "delete_file", about: ["Move"], given: { file: "files/pears.md" } }]);
  const left = async (id: string) => (await get<ProjectFile[]>(`/api/projects/${id}/files`)).length;
  expect([await left(move), await left(fruit)]).toEqual([0, 1]);
});

const operate = (...steps: Step[]): Call => ({ by: MANAGER, name: "operate_app", args: { steps } });

test("the conversation shows what else was done, and nothing is done without a yes", { tags: ["OP-5", "OP-8", "OP-9"] }, async () => {
  const step: Step = { do: "more", to: "POST /api/glossary", value: JSON.stringify(pear) };
  await restartWith({ words: ["ok"], calls: [operate({ do: "list_more" }), operate(step)] });
  const chat = await createChat({ ongoing: true });
  await post(`/api/chats/${chat}/messages`, { text: "It never understands Conference pear", model: FIRST });
  const { approvals } = await watchUntil(chat, ({ approvals }) => approvals.length > 0);
  const actions = [{ action: "add_term", about: [], given: pear }];
  expect(approvals).toMatchObject([{ kind: "operation", edits: [], actions }]);
  await post(`/api/chats/${chat}/approvals/${approvals[0]!.id}`, { decision: "once" });
  const { messages } = await watchUntil(chat, ({ running }) => !running);
  expect(messages.filter(({ role }: Message) => role === "operations")).toMatchObject([{ appActions: actions }]);
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("PUT /api/standards/:id");

  // Nobody has written anything now.
  const agent = await host.agent;
  const offer = agent.operate(chat, [{ do: "change_setting", to: "language", value: "ja" }]);
  const { approvals: open } = await watchUntil(chat, ({ approvals }) => approvals.length > 0);
  await post(`/api/chats/${chat}/approvals/${open[0]!.id}`, { decision: "deny" });
  await expect(offer).rejects.toThrow("The user declined, so nothing was changed");
  await expect(agent.operate(chat, [{ do: "more", to: "GET /api/glossary" }])).resolves.toMatchObject({ actions: [] });
});
