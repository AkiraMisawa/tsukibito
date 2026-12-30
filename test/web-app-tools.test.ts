import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { WebServer } from "../server/webServer.ts";
import type { Approval, Decision } from "../shared/chat.ts";
import type { Condition, EvidenceDetails } from "../shared/conditions.ts";
import type { Call } from "./fake-azure.ts";
import { copies, type FakeForge } from "./fake-forge.ts";
import { addExpert, hiddenFolder } from "./folders.ts";
import { app, azure, createChat, desktop, FIRST, get, ORIGIN, post, restartWith, watchUntil } from "./harness.ts";
import { say } from "./published.ts";
import { openView } from "./view.ts";
import { startForge } from "./web-app/start.ts";

const OPEN: Call = { name: "open_repository", args: { repository: "pricer" } };
const COMMAND = "node server.mjs $PORT";
const START: Call = { name: "start_web_app", args: { repository: "pricer", command: COMMAND, path: "/orders" } };
const USE: Call = { name: "use_browser", args: { steps: ["press Find"], picture: true } };

/** Has an expert make these calls, and answers its questions. Returns those that aren't about the repository. */
async function work(forge: FakeForge, calls: Call[], { hasBrowser = true, answer = "once" as Decision } = {}) {
  addExpert("dev", "Developer", `repositories: [${forge.address}]\n`);
  desktop.openView = hasBrowser ? openView : undefined;
  await restartWith({ words: ["ok"], calls });
  const id = await createChat({ expert: "dev" });
  await post(`/api/chats/${id}/messages`, { text: "Go", model: FIRST });
  const questions: Approval[] = [];
  for (;;) {
    const known = ({ id }: Approval) => questions.some((one) => one.id === id);
    const state = await watchUntil(id, (s) => !s.approvals.every(known) || (!s.running && s.messages.length > 1));
    const question = state.approvals.find((one) => !known(one));
    if (!question) return { id, questions: questions.filter(({ kind }) => kind !== "repository") };
    questions.push(question);
    const decision = question.kind === "repository" ? "once" : answer;
    await post(`/api/chats/${id}/approvals/${question.id}`, { decision });
  }
}

const lastBody = () => JSON.stringify(azure.requests.at(-1)!.body);
const isThere = (address: string) => fetch(address).then(() => true, () => false);
const addressIn = (body: string) => `http://localhost:${/Ready on (\d+)/.exec(body)![1]}`;

test("an expert tries the web app that it changes", { tags: ["WEB-1", "WEB-2", "WEB-3", "WEB-5", "WEB-13"] }, async () => {
  vi.spyOn(WebServer, "hasSandbox").mockResolvedValue(await WebServer.hasSandbox());
  const { id, questions } = await work(await startForge(), [OPEN, START, USE]);
  if (await WebServer.hasSandbox()) expect(questions).toEqual([]);
  const body = lastBody();
  expect(body).toContain("Try a web app that you have changed with start_web_app");
  expect(body).toContain("If the repository has browser tests, add it there");
  expect(body).toContain('/orders \\"Limits');
  expect(body).toContain("Loaded late");
  // The picture that it has asked for
  expect(body).toMatch(/iVBORw0KGgo[\w+/=]{1000}/);
  expect(await isThere(addressIn(body))).toBe(true);
  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE", headers: { origin: ORIGIN } });
  expect(await isThere(addressIn(body))).toBe(false);
});

test("without a sandbox, the user allows the server like a command", { tags: ["WEB-2"] }, async () => {
  vi.spyOn(WebServer, "hasSandbox").mockResolvedValue(false);
  const forge = await startForge();
  const { questions } = await work(forge, [START, OPEN, START, USE], { answer: "deny" });
  expect(questions).toMatchObject([{ kind: "command", inCopy: COMMAND, repository: { name: "pricer" } }]);
  const body = lastBody();
  expect(body).toContain("Call open_repository first");
  expect(body).toContain("The user declined");
  expect(body).toContain("Nothing is open");

  // Once it is allowed for good in the repository, nobody is asked again.
  expect((await work(forge, [OPEN, START], { answer: "always" })).questions).toHaveLength(1);
  expect(lastBody()).toContain("# Limits of today");
  expect((await work(forge, [OPEN, START])).questions).toEqual([]);
  expect(lastBody()).toContain("# Limits of today");
});

test("the pictures of what an expert has tried go with the conversation", { tags: ["WEB-13"] }, async () => {
  const found = { what: "Find lists the limits", works: true, picture: 2, problem: { text: "It listed none", picture: 1 } };
  const list = (...trials: object[]): Call => ({ name: "show_trials", args: { trials } });
  const failed = { what: "Delete asks first", works: false, picture: 2, problem: { text: "It doesn't ask" } };
  const forge = await startForge();
  const { id } = await work(forge, [OPEN, list(found), START, USE, list({ ...found, picture: 3 }), list(found, failed)]);
  expect(lastBody().match(/There is no picture \d/g)).toEqual(["There is no picture 2", "There is no picture 3"]);
  expect(lastBody()).toContain("This was picture 2.");

  await restartWith({ words: ["ok"] });
  const { messages } = await watchUntil(id, () => true);
  const [first, second] = messages.find(({ trials }) => trials)!.trials!;
  expect(first).toMatchObject({ what: found.what, works: true, problem: { text: "It listed none" } });
  expect(second).toEqual({ ...failed, picture: first!.picture });
  const read = async (picture: string) => {
    const answer = await app.request(`${ORIGIN}/api/pictures/${picture}`);
    return { status: answer.status, isPicture: Buffer.from(await answer.arrayBuffer()).includes("PNG") };
  };
  const shown = [first!.picture, first!.problem!.picture!];
  expect(new Set(shown).size).toBe(2);
  for (const picture of shown) expect(await read(picture)).toEqual({ status: 200, isPicture: true });
  expect(await read("x%2f..%2f../requests")).toMatchObject({ status: 404 });
  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE", headers: { origin: ORIGIN } });
  expect(await read(first!.picture)).toMatchObject({ status: 404 });
});

test("a picture of the web app shows that a condition holds", { tags: ["DEV-41", "DEV-42"] }, async () => {
  const what = "Find lists the limits";
  const name = { name: "name_conditions", args: { conditions: [{ what, how: "a look at the page", from: "user" }] } };
  const show = (picture: number) => ({
    name: "verify_condition",
    args: { condition: what, holds: true, said: "Three limits", pictures: [picture] },
  });
  const { id } = await work(await startForge(), [OPEN, name]);
  const change = { name: "create", args: { path: join(copies()[0]!, "new.txt"), file_text: "new\n" } };
  // Opening the web app gave the first picture.
  await restartWith({ words: ["ok"], calls: [START, USE, show(9), change, show(2), USE, show(3)] });
  await say(id);
  expect(lastBody()).toContain("There is no picture 9 any more");
  expect(lastBody()).toContain("- picture 2: is from before the last change of the files");
  expect(lastBody()).toContain("All conditions are verified");
  const { conditions } = await watchUntil(id, () => true);
  const [{ evidence }] = conditions[0]!.conditions as [Condition];
  expect(evidence).toMatchObject([{ holds: true, said: "Three limits" }]);
  const { ran, pictures } = await get<EvidenceDetails>(`/api/evidence/${evidence![0]!.id}`);
  expect(ran).toEqual([]);
  const answer = await app.request(`${ORIGIN}/api/pictures/${pictures[0]}`);
  expect(Buffer.from(await answer.arrayBuffer()).includes("PNG")).toBe(true);
});

test.runIf(await WebServer.hasSandbox())("the server sees what was opened for commands", { tags: ["WEB-2"] }, async () => {
  const data = join(hiddenFolder(), "data");
  const start = { ...START, args: { ...START.args, command: `cat "${data}/prices.txt" && exit 1` } };
  const ask = { name: "ask_for_access", args: { repository: "pricer", kind: "folder", target: data, reason: "It has the prices" } };
  const { questions } = await work(await startForge(), [OPEN, start, ask, start]);
  expect(questions).toMatchObject([{ kind: "folder", path: data }]);
  expect(lastBody().split("four apples")).toHaveLength(2);
});

test("there are no such tools without the browser of the desktop app", { tags: ["WEB-1"] }, async () => {
  await work(await startForge(), [OPEN], { hasBrowser: false });
  expect(lastBody()).toContain("open_repository");
  expect(lastBody()).not.toMatch(/web_app|use_browser/);
});
