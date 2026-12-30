import { join } from "node:path";
import { expect, test } from "vitest";
import { hasSandbox } from "../server/claude/sandbox.ts";
import type { ChatSummary } from "../shared/chat.ts";
import { standingOf } from "../shared/conditions.ts";
import type { Call } from "./fake-azure.ts";
import { startFakeForge } from "./fake-forge.ts";
import { hiddenFolder } from "./folders.ts";
import { azure, createChat, FIRST, get, post, restartWith, settle, watchUntil, WITH_CLAUDE } from "./harness.ts";
import { propose, requestOf, say } from "./published.ts";
import { begin, CUT, REST, run, search, setPrice, verify, work } from "./verified.ts";

// An expert that hasn't verified every condition of its work.

const SANDBOX = process.platform !== "win32" && (await hasSandbox());
const FINISH: Call = { name: "finish_request", args: { conclusion: "The prices are numbers" } };
const ABOUT = { why: "The page needs prices.example", tried: ["Opened it without: it stays empty"] };
const ask = (conditions: string[], more: object = {}): Call => ({
  name: "ask_about_conditions",
  args: { conditions, ...ABOUT, ...more },
});
/** Shows that a condition holds */
const show = (what: string) => verify(what, { commands: [search("2")] });

const ended = (id: string) => watchUntil(id, ({ running }) => !running);
const all = async (id: string) => (await ended(id)).conditions[0]!.conditions;
const cardOf = async (id: string) => (await get<ChatSummary[]>("/api/chats")).find((chat) => chat.id === id)!.inquiry;
const decide = async (id: string, text: string, way?: string) =>
  post(`/api/chats/${id}/inquiry`, { id: (await cardOf(id))!.id, answers: [text], way });
/** What the model got last, and how often the app had an expert go on */
const lastBody = () => JSON.stringify(azure.requests.at(-1)!.body);
const reminders = () => lastBody().split('kind=\\"before-end\\"').length - 1;

test("an expert goes on once when it would end with conditions that aren't verified", { tags: ["DEV-49"] }, async () => {
  const id = await begin(await startFakeForge());
  // Nothing has changed yet, so it can still ask what it doesn't know.
  await say(id);
  expect(reminders()).toBe(0);
  setPrice("2");
  await work(id, run(search("2")), show(CUT));
  expect(reminders()).toBe(1);
  expect(lastBody()).toContain(`The work isn't done. Still to verify:\\n- ${REST} (a search)\\nUse verify_condition`);
  const { messages } = await ended(id);
  expect(messages.filter(({ role }) => role === "user")).toHaveLength(3);
  // These are the same files, so an answer to a question of the user doesn't begin it again.
  await say(id, "What is a price?");
  expect(reminders()).toBe(1);
  setPrice("3");
  await say(id);
  expect(reminders()).toBe(2);
  setPrice("2");
  await work(id, run(search("2")), show(CUT), show(REST));
  expect(reminders()).toBe(2);
});

test("an expert goes on with a change of the app before it hears what is still to verify", { tags: ["DEV-49", "OP-11"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  const steps = [{ do: "add_to_project", to: "move", value: "https://github.com/acme/curves.git" }];
  await restartWith({ words: ["ok"], calls: [{ name: "operate_app", args: { steps } }] });
  await post(`/api/chats/${id}/messages`, { text: "Take the new curves, too", model: FIRST });
  const { approvals } = await watchUntil(id, ({ approvals }) => approvals.length > 0);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "once" });
  await settle();
  await ended(id);
  expect(reminders()).toBe(1);
  expect(lastBody().indexOf('kind=\\"changed\\"')).toBeGreaterThan(0);
  expect(lastBody().indexOf('kind=\\"changed\\"')).toBeLessThan(lastBody().indexOf('kind=\\"before-end\\"'));
});

test("an expert says that work is done only once every condition is verified", { tags: ["DEV-49"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  const change = propose({ title: "Round", description: "Rounded", branch: "round" });
  const [, , refused] = await work(id, run(search("2")), show(CUT), change, FINISH);
  expect(refused).toContain(`The work isn't done. Still to verify:\n- ${REST} (a search)`);
  // Also once nothing is different any more from what was published
  expect((await requestOf(id)).pullRequests).toHaveLength(1);
  expect(await requestOf(id)).toMatchObject({ state: "waiting" });
  const [, done] = await work(id, run(search("2")), show(REST), FINISH);
  expect(done).toContain("Marked as done");
  expect((await requestOf(id)).conclusion).toBe("The prices are numbers");
});

test("the user drops conditions that can't be verified", { tags: ["DEV-44"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  const [, twice, shown] = await work(id, run(search("2")), show(CUT), ask([CUT, REST]), ask([REST], { look: "The page of prices" }));
  expect(twice).toContain(`"${CUT}" is verified already`);
  expect(shown).toContain("say that the work isn't done, and what is");
  // It goes on once the user has answered, so nothing has it go on before.
  expect(reminders()).toBe(0);
  const { blocked, questions } = (await cardOf(id))!;
  expect({ blocked, questions }).toEqual({
    blocked: { conditions: [{ id: expect.any(String), what: REST }], ...ABOUT, look: "The page of prices" },
    questions: [],
  });
  expect(await requestOf(id)).toMatchObject({ state: "waiting" });

  // There is nothing to open.
  expect((await decide(id, "Open it", "allow")).status).toBe(400);
  await restartWith({ words: ["ok"] });
  expect((await decide(id, "Drop it", "drop")).status).toBe(202);
  const { messages } = await ended(id);
  expect(messages.at(-2)).toMatchObject({ role: "user", text: "Drop it", quote: { text: REST } });
  expect(lastBody()).toContain(`They are now:\\n- ${CUT} (a search): verified`);
  expect((await all(id)).map(({ dropped = false }) => dropped)).toEqual([false, true]);
  expect(await cardOf(id)).toBeUndefined();
});

test("the user answers about a condition in their own words", { tags: ["DEV-44"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  await work(id, ask([CUT, REST]));
  const text = "Take the prices of last night";
  expect((await decide(id, text)).status).toBe(202);
  const { messages } = await ended(id);
  expect(messages.findLast(({ role }) => role === "user")).toMatchObject({ text, quote: { text: `${CUT}\n${REST}` } });
  expect((await all(id)).map(standingOf)).toEqual(["open", "open"]);
});

test("what the user has seen themselves is evidence", { tags: ["DEV-44"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  await work(id, ask([CUT, REST]));
  const [cut, rest] = await all(id);
  const look = (condition: string, holds: boolean, said: string) =>
    post(`/api/chats/${id}/conditions/${condition}/evidence`, { holds, said, text: `I have looked: ${said || "fine"}` });
  const before = (await ended(id)).messages.length;
  await look(cut!.id, true, "");
  // The expert goes on once the user has looked at the other one, too.
  expect((await cardOf(id))!.blocked!.conditions).toEqual([{ id: rest!.id, what: REST }]);
  expect((await ended(id)).messages).toHaveLength(before);
  expect((await look(cut!.id, true, "")).status).toBe(409);
  await look(rest!.id, false, "The third one is gone");
  await watchUntil(id, ({ running, messages }) => !running && messages.length > before);
  expect(await cardOf(id)).toBeUndefined();
  const news = `- ${CUT} (a search): verified, as the user has seen\\n- ${REST} (a search): didn't hold, as the user has seen (\\"The third one is gone\\")`;
  expect(lastBody()).toContain(news);
  expect((await all(id)).map(standingOf)).toEqual(["verified", "failed"]);
  expect((await all(id))[0]!.evidence).toMatchObject([{ byUser: true, holds: true, said: "" }]);

  // It is about the files as they were then.
  setPrice("3");
  await say(id);
  expect((await all(id)).map(standingOf)).toEqual(["outdated", "outdated"]);
});

test.runIf(SANDBOX)("the user opens what is missing to verify a condition", { tags: ["DEV-44", "DEV-22"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  const data = join(hiddenFolder(), "data");
  const command = `grep four "${data}/prices.txt"`;
  const compare = run(command);
  const [closed] = await work(id, compare, ask([REST], { needs: "~" }), ask([REST], { needs: data }));
  expect(closed).toContain("That holds much more than the work needs");
  expect((await cardOf(id))!.blocked!.needs).toEqual({ kind: "folder", target: data });
  await restartWith({ words: ["ok"], calls: [compare, verify(REST, { commands: [command] }), ask([CUT], { needs: data })] });
  expect((await decide(id, "Allow it", "allow")).status).toBe(202);
  await watchUntil(id, ({ running, conditions }) => !running && standingOf(conditions[0]!.conditions[1]!) === "verified");
  expect(lastBody()).toContain("four apples");
  expect(lastBody()).toContain("Your commands can read that already");
});

// The sandbox of Copilot can't open single sites everywhere.
test.runIf(SANDBOX && WITH_CLAUDE)("the user opens a site that is missing to verify a condition", { tags: ["DEV-44", "DEV-22"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  const [local] = await work(id, ask([REST], { needs: "localhost" }), ask([REST], { needs: "https://prices.example/today" }));
  expect(local).toContain("Not for servers on this computer");
  expect((await cardOf(id))!.blocked!.needs).toEqual({ kind: "site", target: "prices.example" });
});

test("tsukibito finds how many conditions of a request are verified", { tags: ["DEV-47"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  await work(id, run(search("2")), show(CUT));
  expect((await requestOf(id)).verified).toEqual({ count: 1, all: 2 });
  await restartWith({ words: ["One of two"], calls: [{ name: "find_requests", args: { words: "" } }] });
  await say(await createChat({ project: "move" }), "How far is it?");
  expect(lastBody()).toContain('\\"verified\\":\\"1 of 2 conditions\\"');
});
