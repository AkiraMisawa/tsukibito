import { beforeEach, expect, test } from "vitest";
import { SETTINGS, type Step } from "../server/appDesk.ts";
import { jsonSchema } from "../server/configFile.ts";
import type { ChatState, ChatSummary, Message } from "../shared/chat.ts";
import type { AppEdit } from "../shared/operations.ts";
import type { Project } from "../shared/projects.ts";
import { listSettings, type SettingsView } from "../shared/settings.ts";
import type { Triggers } from "../shared/triggers.ts";
import type { TaskView } from "../shared/tasks.ts";
import type { Call } from "./fake-azure.ts";
import { addExpert } from "./folders.ts";
import { azure, createChat, FIRST, get, host, post, put, restartWith, SECOND, settle, watchUntil, WITH_CLAUDE } from "./harness.ts";

// What tsukibito changes about the app when the user says so.

const MANAGER = "Like the manager of an entertainer";
const STOCK = "Instructions for stock";

/** What the user was asked, and what they answer */
let asked: AppEdit[][];
let agrees: boolean;

beforeEach(() => {
  asked = [];
  agrees = true;
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
});

/** Has tsukibito take steps, such as ["rename_request", "pears", "Apples"]. */
async function take(steps: [Step["do"], to?: string, value?: string][], project?: string) {
  const { appDesk } = await host.agent;
  return appDesk.take(steps.map(([name, to, value]) => ({ do: name, to, value })), { project, model: FIRST }, async ({ edits }) => {
    asked.push(edits);
    return agrees;
  });
}
const undo = (edit: AppEdit | undefined) => post("/api/operations/undo", edit);

const request = async (id: string) => (await get<ChatSummary[]>("/api/chats")).find((chat) => chat.id === id);
const works = async () => (await get<Triggers>("/api/triggers")).triggers;
const project = async (id: string) => (await get<Project[]>("/api/projects")).find((project) => project.id === id);
const settings = async () => (await get<SettingsView>("/api/settings")).values;
const daysOff = async () => (await get<TaskView>("/api/tasks")).daysOff;

/** Has Stock answer a request with this title. Returns its id. */
async function addRequest(title: string, more: object = {}): Promise<string> {
  const id = await createChat({ expert: "stock", ...more });
  await post(`/api/chats/${id}/messages`, { text: "Hello", model: FIRST });
  await settle();
  await put(`/api/chats/${id}/title`, { title });
  return id;
}
async function addWork(title: string, more: object = {}): Promise<string> {
  const when = { kind: "schedule", time: "18:00", days: [1, 5] };
  const work = { expert: "stock", title, message: "Count", when, maxTokens: 1000, maxRunsPerDay: 2, enabled: true, ...more };
  await post("/api/triggers", work);
  return (await works()).at(-1)!.id;
}
const addProject = async (name: string, more: object = {}): Promise<string> =>
  (await (await post("/api/projects", { name, ...more })).json()).id;

test("tsukibito renames requests and tidies them up", { tags: ["OP-1", "OP-2"] }, async () => {
  await restartWith({ words: ["ok"] });
  const pears = await addRequest("Count the pears");
  const { text, edits } = await take([
    ["rename_request", "count pears", " Pears of\nDecember "],
    ["put_away_request", pears.slice(-8)],
  ]);
  expect(asked).toEqual([]);
  expect(text).toContain('request "Count the pears": title is now "Pears of December"');
  expect(edits).toMatchObject([
    { thing: "request", id: pears, name: "Count the pears", field: "title", before: "Count the pears", after: "Pears of December" },
    { thing: "request", id: pears, field: "tidied", before: false, after: true },
  ]);
  expect(await request(pears)).toMatchObject({ title: "Pears of December", request: { tidied: true } });

  // Each one goes back by itself, but only once.
  expect((await undo(edits[1])).status).toBe(204);
  expect((await request(pears))?.request?.tidied).toBeFalsy();
  expect((await undo(edits[1])).status).toBe(409);
  await put(`/api/chats/${pears}/title`, { title: "Pears" });
  expect((await undo(edits[0])).status).toBe(409);
  expect(await request(pears)).toMatchObject({ title: "Pears" });
  expect(await take([["bring_back_request", "pears"]])).toEqual({ text: "It is like that already", edits: [], actions: [] });

  expect(await take([["end_request", "pears"]])).toMatchObject({ edits: [{ field: "done", before: false, after: true }] });
  expect((await request(pears))?.request?.state).toBe("done");
});

test("nothing changes if it isn't clear what is meant", { tags: ["OP-1", "OP-6"] }, async () => {
  await restartWith({ words: ["ok"] });
  const [first, second] = [await addRequest("Pears in stock"), await addRequest("Pears on the way")];
  await expect(take([["rename_request", second, "Apples"], ["put_away_request", "pears"]])).rejects.toThrow(
    `Nothing was changed. "pears" can be any of these. Ask the user:\n${second.slice(-8)} Pears on the way\n${first.slice(-8)} Pears in stock`,
  );
  await expect(take([["put_away_request", "plums"]])).rejects.toThrow(/No request has the words "plums"/);
  await expect(take([["put_away_request"]])).rejects.toThrow("Say in `to` which request is meant");
  await expect(take([["rename_request", second]])).rejects.toThrow("Say in `value`");
  await expect(take([["rename_request", second, "x".repeat(201)]])).rejects.toThrow("at most 200");
  expect((await request(second))?.title).toBe("Pears on the way");

  // Only the other one can be meant.
  await take([["put_away_request", first]]);
  await take([["put_away_request", "pears"]]);
  expect((await request(second))?.request?.tidied).toBe(true);
});

test("a request that is in progress is left alone, and one is deleted only after a question", { tags: ["OP-3", "OP-6"] }, async () => {
  const { promise: until, resolve: goOn } = Promise.withResolvers<void>();
  await restartWith({ words: ["o", "k"], until });
  const id = await createChat({ expert: "stock" });
  await post(`/api/chats/${id}/messages`, { text: "Count the pears", model: FIRST });
  await expect.poll(async () => (await request(id))?.request?.since).toBeDefined();
  await expect(take([["put_away_request", id]])).rejects.toThrow("still in progress");
  await expect(take([["end_request", id]])).rejects.toThrow("still in progress");
  goOn();
  await settle();

  agrees = false;
  await expect(take([["delete_request", id]])).rejects.toThrow("The user declined");
  expect(await request(id)).toBeDefined();
  agrees = true;
  const { edits } = await take([["delete_request", id]]);
  expect(asked).toMatchObject([[{ field: "gone", id }], [{ field: "gone", id }]]);
  expect(await request(id)).toBeUndefined();
  expect((await undo(edits[0])).status).toBe(409);
});

test("what changes while the user is asked stays as it is", { tags: ["OP-3", "OP-6"] }, async () => {
  const id = await addProject("Move", { instructions: "Be brief" });
  const { appDesk } = await host.agent;
  const steps: Step[] = [{ do: "set_rules", to: "move", value: "Be polite" }, { do: "set_goal", to: "move", value: "Done" }];
  const taken = appDesk.take(steps, { project: undefined, model: FIRST }, async () => {
    (await host.agent).projects.change(id, { instructions: "Be kind" });
    return true;
  });
  await expect(taken).rejects.toThrow("something else has changed it meanwhile");
  expect(await project(id)).toMatchObject({ instructions: "Be kind", goal: "" });
});

test("tsukibito sees automatic work and changes when it starts", { tags: ["OP-1", "OP-2", "OP-3"] }, async () => {
  await restartWith({ words: ["ok"] });
  const [count, watch] = [await addWork("Count the pears"), await addWork("Read the prices", { when: { kind: "files", path: "/prices/*.csv" }, enabled: false })];
  await addWork("Check every day", { when: { kind: "schedule", time: "07:00", days: [] } });
  const list = async () => (await take([["list_triggers"]])).text.split("\n");
  const [head, ...lines] = await list();
  expect(head).toBe("Automatic work: id | title | expert | when | state");
  expect(lines[0]).toBe(`${count.slice(-8)} | Count the pears | stock | 18:00 mon,fri | on`);
  expect(lines[1]).toBe(`${watch.slice(-8)} | Read the prices | stock | new files /prices/*.csv | off`);
  expect(lines[2]).toContain("| 07:00 every day | on");

  const when = async (value: string) => {
    await take([["set_time_of_trigger", "count", value]]);
    return (await works())[0]!.when;
  };
  const { edits } = await take([["set_time_of_trigger", "count", "8:30"], ["switch_on_trigger", "prices"]]);
  expect(edits).toMatchObject([{ before: { time: "18:00", days: [1, 5] }, after: { kind: "schedule", time: "08:30", days: [1, 5] } }, { field: "enabled" }]);
  // Nothing else about it has changed.
  expect((await works())[0]).toMatchObject({ message: "Count", maxTokens: 1000, enabled: true });
  expect(await when("Tuesday and thu")).toMatchObject({ time: "08:30", days: [2, 4] });
  expect(await when("09:15 weekdays")).toMatchObject({ time: "09:15", days: [1, 2, 3, 4, 5] });
  expect(await when("09:15 every day")).toMatchObject({ days: [] });
  for (const wrong of ["25:00", "soon", ""]) await expect(when(wrong)).rejects.toThrow('Write the time as "HH:mm"');
  await expect(take([["set_time_of_trigger", "prices", "8:30"]])).rejects.toThrow("Use save_trigger");
  expect((await undo(edits[1])).status).toBe(204);
  expect((await works())[1]!.enabled).toBe(false);

  await take([["switch_off_trigger", "count"], ["pause_all_triggers"]]);
  expect((await list()).slice(-1)).toEqual(["All of it is paused"]);
  const resumed = await take([["resume_all_triggers"], ["run_trigger", "count"]]);
  expect(resumed.edits).toMatchObject([{ thing: "allWork", before: true, after: false }, { field: "run" }]);
  await settle();
  expect((await works())[0]!.lastRun?.chatId).toBeDefined();
  expect((await undo(resumed.edits[1])).status).toBe(409);

  expect(asked).toEqual([]);
  await take([["delete_trigger", "count"]]);
  expect(asked).toHaveLength(1);
  expect((await works()).map(({ title }) => title)).toEqual(["Read the prices", "Check every day"]);
});

test("work that is running isn't started again", { tags: ["OP-6"] }, async () => {
  const { promise: until, resolve: goOn } = Promise.withResolvers<void>();
  await restartWith({ words: ["o", "k"], until });
  await addWork("Count the pears");
  await take([["run_trigger", "pears"]]);
  await expect(take([["run_trigger", "pears"]])).rejects.toThrow("running already");
  expect((await take([["list_triggers"]])).text).toContain("| running");
  goOn();
  await settle();
});

test("tsukibito changes a project", { tags: ["OP-1", "OP-2", "OP-3"] }, async () => {
  const id = await addProject("Move to 5.0", { goal: "Same numbers", repositories: ["https://git.invalid/risk/pricer.git"] });
  const { edits } = await take([
    ["rename_project", "move", "Library 5.0"],
    ["set_goal", "move", ""],
    ["pause_project", id],
  ]);
  expect(asked).toEqual([]);
  expect(await project(id)).toMatchObject({ name: "Library 5.0", goal: "", state: "paused" });
  for (const edit of edits) expect((await undo(edit)).status).toBe(204);
  expect(await project(id)).toMatchObject({ name: "Move to 5.0", goal: "Same numbers", state: "active" });

  // What its experts go by and what they can reach is for the user to confirm, in one card.
  await take([
    ["add_rule", "move", "Compare with 4.8"],
    ["add_rule", "move", "Write in English"],
    ["add_to_project", "move", "~/batch"],
    ["add_to_project", "move", "https://git.invalid/risk/library"],
  ]);
  expect(asked).toMatchObject([
    [
      { field: "instructions", before: "", after: "Compare with 4.8\nWrite in English" },
      { field: "folders", before: [], after: ["~/batch"] },
      { field: "repositories" },
    ],
  ]);
  const { text } = await take([["list_projects", "move"]]);
  expect(JSON.parse(text)).toMatchObject({ rules: "Compare with 4.8\nWrite in English", folders: ["~/batch"], experts: [] });

  // Less than before needs no question.
  await take([
    ["take_from_project", "move", "pricer"],
    ["take_from_project", "move", "~/batch"],
    ["take_from_project", "move", "Sales"],
  ]);
  expect(asked).toHaveLength(1);
  expect(await project(id)).toMatchObject({ repositories: ["https://git.invalid/risk/library"], folders: [], experts: ["stock"] });
  await expect(take([["take_from_project", "move", "stock"]])).rejects.toThrow("the only expert");
  await expect(take([["take_from_project", "move", "pricer"]])).rejects.toThrow(`"pricer" isn't in the project`);
  await take([["add_to_project", "move", "sales"]]);
  expect(asked).toHaveLength(1);
  expect((await project(id))?.experts).toEqual(["stock", "sales"]);
  expect(await take([["add_to_project", "move", "Sales"]])).toMatchObject({ edits: [] });

  await take([["archive_project", "move"]]);
  await take([["resume_project", "move"]]);
  await take([["set_rules", "move", "Be brief"]]);
  await take([["delete_project", "move"]]);
  expect(asked).toHaveLength(3);
  expect(await project(id)).toBeUndefined();
  expect((await take([["list_projects"]])).text).toBe("There are none");
});

test("a project takes only what it can hold", { tags: ["OP-6"] }, async () => {
  const id = await addProject("Move", { repositories: ["https://git.invalid/risk/pricer"] });
  await expect(take([["add_to_project", "move", "sales"]])).rejects.toThrow("All experts are in this project already");
  await expect(take([["add_to_project", "move", "https://other.invalid/pricer"]])).rejects.toThrow("Two repositories have the same name");
  await expect(take([["add_to_project", "move"]])).rejects.toThrow("Say in `value`");
  expect(asked).toEqual([]);
  expect(await take([["add_to_project", id, "https://git.invalid/risk/pricer.git"]])).toMatchObject({ edits: [] });
});

test("in a project, tsukibito reaches only what belongs to it", { tags: ["OP-1"] }, async () => {
  await restartWith({ words: ["ok"] });
  const [move, other] = [await addProject("Move"), await addProject("Month end")];
  const inside = await addRequest("Pears here", { project: move });
  await addRequest("Pears there", { project: other });
  await addWork("Count there", { project: other });
  const { edits } = await take([["put_away_request", "pears"], ["set_goal", undefined, "Done by May"]], move);
  expect(edits).toMatchObject([{ id: inside }, { thing: "project", id: move, field: "goal" }]);
  await expect(take([["set_goal", "month", "?"]], move)).rejects.toThrow("No project has the words");
  await expect(take([["switch_off_trigger", "count"]], move)).rejects.toThrow("No automatic work has the words");
  expect((await take([["list_projects"]], move)).text).not.toContain("Month end");
  expect((await take([["list_triggers"]], move)).text).not.toContain("Count there");
  // The reply that does it would break off.
  for (const step of ["pause_project", "archive_project", "delete_project"] as const) {
    await expect(take([[step]], move)).rejects.toThrow("isn't possible from within the project");
  }
});

test("tsukibito changes days off and settings, and undoing brings back the usual value", { tags: ["OP-1", "OP-2", "OP-3"] }, async () => {
  const { edits } = await take([
    ["add_day_off", "2027-01-15"],
    ["add_day_off", undefined, "2027-01-18"],
    ["change_setting", "workday.start", "08:30"],
    ["change_setting", "workday.days", "[1,2,3]"],
    ["change_setting", "brief.parts", "decisions, today"],
    ["change_setting", "notify begins", "false"],
    ["change_setting", "language", "en"],
  ]);
  expect(asked).toEqual([]);
  expect(await daysOff()).toEqual(["2027-01-15", "2027-01-18"]);
  expect(await settings()).toMatchObject({ workday: { start: "08:30", days: [1, 2, 3] }, brief: { notify: false, parts: ["decisions", "today"] } });
  expect(edits[2]).toEqual({ thing: "setting", id: "workday.start", name: "workday.start", field: "value", after: "08:30", usual: "09:00" });
  for (const edit of edits) expect((await undo(edit)).status).toBe(204);
  expect(await daysOff()).toEqual([]);
  expect(await settings()).not.toHaveProperty("workday");

  await take([["remove_day_off", "2027-01-15"]]);
  await expect(take([["add_day_off", "Friday"]])).rejects.toThrow("Write it as YYYY-MM-DD");
  const { text } = await take([["list_settings"]]);
  expect(text).toContain('workday.start | Start of the working day | "09:00"');
  expect(text).toContain("appearance.fontFamily | Font | the usual");
  expect(text).not.toContain("permissions");
});

test("models, efforts and limits change only after a question", { tags: ["OP-3"] }, async () => {
  await restartWith({ words: ["ok"] });
  const named = WITH_CLAUDE ? "sonnet" : "gpt 4.1";
  await take([
    ["set_expert_model", "Stock", named],
    ["set_expert_effort", "stock", "High"],
    ["change_setting", "defaultModel", named],
    ["change_setting", "parallelRequests", "5"],
    ["change_setting", "instructions", "Be brief"],
  ]);
  expect(asked).toHaveLength(1);
  expect(await settings()).toMatchObject({
    ...{ defaultModel: SECOND, parallelRequests: 5, instructions: "Be brief" },
    experts: { stock: { model: SECOND, effort: "high" } },
  });
  await take([["set_expert_model", "stock"], ["set_expert_effort", "stock", ""]]);
  expect((await settings()).experts?.stock ?? {}).toEqual({});
  await expect(take([["set_expert_effort", "stock", "a lot"]])).rejects.toThrow("The levels are");
  await expect(take([["set_expert_model", "stock", "nothing"]])).rejects.toThrow('There is no model "nothing"');
});

test("what decides who may do what stays with the user", { tags: ["OP-4", "OP-6"] }, async () => {
  const before = await settings();
  const keys = listSettings(jsonSchema()).map(({ key }) => key).filter((key) => !SETTINGS[key]);
  expect(keys).toEqual(
    expect.arrayContaining(["permissions.mode", "permissions.model", "sandbox.homeFolder", "sandbox.open", "mcpServers", "azure.baseUrl", "claude.enabled"]),
  );
  expect(keys).toEqual(expect.arrayContaining(["sharing.repository", "personalRepository", "handOverFolder", "gitPath", "voice.transcribe", "experts"]));
  for (const key of keys) {
    await expect(take([["change_setting", "workday.start", "08:00"], ["change_setting", key, "x"]])).rejects.toThrow(`Only the user can change ${key}`);
  }
  await expect(take([["change_setting", "colour", "x"]])).rejects.toThrow(/No setting has the words "colour"[^]*workday\.start \| Start of the working day/);
  await expect(take([["change_setting", "workday.start", "soon"]])).rejects.toThrow("workday.start");
  await expect(take([["change_setting", "brief.notify", "yes"]])).rejects.toThrow("of the type boolean");
  expect(await settings()).toEqual(before);
  expect(asked).toEqual([]);
});

test("automatic work can be replaced after a review", { tags: ["OP-7"] }, async () => {
  const id = await addWork("Count the pears", { enabled: false });
  const { text } = await take([["list_triggers", "pears"]]);
  const known = JSON.parse(text);
  expect(known).toMatchObject({ expert: "stock", message: "Count", maxRunsPerDay: 2 });
  const save = { by: MANAGER, name: "save_trigger", args: { ...known, expert: "sales", message: "Count twice", replaces: id.slice(-8) } };
  await restartWith({ words: ["ok"], calls: [save, save] });
  const chat = await createChat({ ongoing: true });
  await post(`/api/chats/${chat}/messages`, { text: "Sales should count the pears, and twice", model: FIRST });
  const answer = async (decision: string) => {
    const { approvals } = await watchUntil(chat, ({ approvals }) => approvals.length > 0);
    expect(approvals).toMatchObject([{ kind: "trigger", name: "Sales", replaces: "Count the pears", trigger: { message: "Count twice" } }]);
    expect((await works())[0]).toMatchObject({ expert: "stock", message: "Count" });
    await post(`/api/chats/${chat}/approvals/${approvals[0]!.id}`, { decision });
    await watchUntil(chat, ({ approvals: now }) => now[0]?.id !== approvals[0]!.id);
  };
  await answer("deny");
  await answer("once");
  await settle();
  // It is still switched off.
  expect(await works()).toMatchObject([{ id, expert: "sales", message: "Count twice", enabled: false }]);
});

const operate = (...steps: Step[]): Call => ({ by: MANAGER, name: "operate_app", args: { steps } });
const shown = (messages: Message[]) => messages.flatMap(({ appEdits = [] }) => appEdits.map(({ name, field, after }) => [name, field, after]));

test("the conversation shows what tsukibito has changed", { tags: ["OP-2", "OP-3"] }, async () => {
  const id = await addProject("Move");
  await restartWith({
    words: ["ok"],
    calls: [
      operate({ do: "set_goal", to: "move", value: "Done by May" }),
      operate({ do: "set_rules", to: "move", value: "Be brief" }),
      operate({ do: "set_rules", to: "move", value: "Be kind" }),
    ],
  });
  const chat = await createChat({ ongoing: true });
  await post(`/api/chats/${chat}/messages`, { text: "It should be done by May, and be brief there", model: FIRST });
  const answer = async (rules: string, decision: string) => {
    const isAsked = ({ approvals }: ChatState) => JSON.stringify(approvals).includes(rules);
    const { approvals } = await watchUntil(chat, isAsked);
    expect(approvals).toMatchObject([{ kind: "operation", edits: [{ field: "instructions", after: rules }] }]);
    await post(`/api/chats/${chat}/approvals/${approvals[0]!.id}`, { decision });
  };
  await watchUntil(chat, ({ approvals }) => approvals.length > 0);
  expect(await project(id)).toMatchObject({ goal: "Done by May", instructions: "" });
  // Nothing allows the next one.
  await answer("Be brief", "session");
  await answer("Be kind", "deny");
  const { messages } = await watchUntil(chat, ({ running }) => !running);
  expect(shown(messages)).toEqual([["Move", "goal", "Done by May"], ["Move", "instructions", "Be brief"]]);
  expect(await project(id)).toMatchObject({ instructions: "Be brief" });
  // It is still there after a restart.
  await restartWith({ words: ["ok"] });
  expect(shown((await watchUntil(chat, () => true)).messages)).toHaveLength(2);
});

test("without a message of the user, tsukibito only offers a change", { tags: ["OP-5"] }, async () => {
  const id = await addProject("Move");
  await restartWith({
    words: ["Set the name ", "to Relocation"],
    calls: [
      { by: MANAGER, name: "ask_expert", args: { expert: "stock", title: "Pears", message: "Count", follow_up: true } },
      { by: STOCK, name: "finish_request", args: { conclusion: "Counted" } },
      // Once it has the answer. It could do that at once if the user had said so.
      { ...operate({ do: "rename_project", to: "move", value: "Relocation" }), by: "Set the name to Relocation" },
    ],
  });
  const chat = await createChat({ ongoing: true });
  await post(`/api/chats/${chat}/messages`, { text: "Count the pears", model: FIRST });
  const { approvals } = await watchUntil(chat, ({ approvals }) => approvals.length > 0);
  expect(approvals).toMatchObject([{ kind: "operation", edits: [{ field: "name", before: "Move", after: "Relocation" }] }]);
  await post(`/api/chats/${chat}/approvals/${approvals[0]!.id}`, { decision: "deny", said: "Everybody knows it as Move" });
  await settle();
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("Everybody knows it as Move");
  expect((await project(id))?.name).toBe("Move");
});

/** Has Stock work on something, and agrees to what it offers. Returns the conversation once that is done. */
async function workOn(chat: string): Promise<{ approvals: ChatState["approvals"]; messages: Message[] }> {
  await post(`/api/chats/${chat}/messages`, { text: "Correct the rounding", model: FIRST });
  const { approvals } = await watchUntil(chat, ({ approvals }) => approvals.length > 0);
  await post(`/api/chats/${chat}/approvals/${approvals[0]!.id}`, { decision: "once" });
  await settle();
  return { approvals, messages: (await watchUntil(chat, ({ running }) => !running)).messages };
}
const roles = (messages: Message[]) => messages.map(({ role, automatic }) => (automatic ? `${role} by itself` : role));
const WITH_CODE = "open_repository";
const isOffered = (tool: string) => JSON.stringify(azure.requests.at(-1)!.body).includes(tool);

test("an expert that lacks a repository offers to add it, and goes on with it", { tags: ["OP-11", "OP-5", "OP-3"] }, async () => {
  const move = await addProject("Move");
  const address = "https://github.com/acme/pricer.git";
  await restartWith({ words: ["ok"], calls: [{ ...operate({ do: "add_to_project", to: "move", value: address }), by: STOCK }] });
  const chat = await createChat({ expert: "stock", project: move });
  const { approvals, messages } = await workOn(chat);
  expect(approvals).toMatchObject([{ kind: "operation", edits: [{ field: "repositories", before: [], after: [address] }] }]);
  expect(await project(move)).toMatchObject({ repositories: [address] });
  expect(roles(messages)).toEqual(["user", "operations", "assistant", "resume by itself", "assistant"]);
  expect(isOffered(WITH_CODE)).toBe(true);
});

test("a request outside of projects goes on in the one that has what it needs", { tags: ["OP-11", "OP-8", "OP-10"] }, async () => {
  const move = await addProject("Move", { repositories: ["https://github.com/acme/pricer.git"], instructions: "Count twice" });
  const step: Step = { do: "more", to: "PUT /api/chats/this/project", value: JSON.stringify({ project: "move" }) };
  await restartWith({ words: ["ok"], calls: [{ ...operate(step), by: STOCK }] });
  const chat = await createChat({ expert: "stock" });
  const { approvals, messages } = await workOn(chat);
  // What there is, but nothing that is only for the user
  const agent = await host.agent;
  const { text } = await agent.operate(chat, [{ do: "list_projects" }]);
  expect(text).toContain("pricer.git");
  expect(text).not.toContain("Count twice");
  for (const step of [{ do: "list_projects", to: "move" }, { do: "list_settings" }, { do: "more", to: "GET /api/tasks" }] as Step[]) {
    await expect(agent.operate(chat, [step])).rejects.toThrow("Only tsukibito can look at that");
  }
  expect(approvals).toMatchObject([{ kind: "operation", actions: [{ action: "move_request", given: { project: "Move" } }] }]);
  expect(await request(chat)).toMatchObject({ project: move });
  expect(roles(messages).slice(1)).toEqual(["operations", "assistant", "resume by itself", "assistant"]);
  expect(isOffered(WITH_CODE)).toBe(true);
});
