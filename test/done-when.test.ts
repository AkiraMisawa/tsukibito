import { expect, test } from "vitest";
import { isWanted, type ConditionList } from "../shared/conditions.ts";
import type { Call, FakeOptions } from "./fake-azure.ts";
import { startFakeForge } from "./fake-forge.ts";
import { addExpert, write } from "./folders.ts";
import { app, azure, createChat, FIRST, host, ORIGIN, post, put, restartWith, watchUntil } from "./harness.ts";
import { check, publish, say } from "./published.ts";

const ATM = "The calibration ends at the money";
const SAME = "The prices of the other trades stay the same";
const FAST = "The calibration isn't slower";

type Named = { what: string; how: string; from: string };

const name = (...conditions: Named[]): Call => ({ name: "name_conditions", args: { conditions } });
const byTest = { what: ATM, how: "a test that failed before", from: "user" };
const byPrices = { what: SAME, how: "1,204 prices, before and after", from: "sales" };
const byTime = { what: FAST, how: "the time of 200 runs", from: "you" };
/** What the user writes next. The instructions have no such words */
const AGAIN = "And the pears?";
const FINISH: Call = { name: "finish_request", args: { conclusion: "It ends" } };

/** Opens a request to a developer in a project, where another expert can help. */
async function begin(calls: Call[], options: Partial<FakeOptions> = {}): Promise<string> {
  addExpert("dev", "Developer");
  addExpert("sales", "Sales");
  write("projects/move/PROJECT.md", "---\nname: Move the prices\nrepositories: [https://forge.invalid/acme/pricer.git]\n---\n");
  await restartWith({ words: ["ok"], calls, ...options });
  return createChat({ project: "move", expert: "dev" });
}

const atRest = (id: string) => watchUntil(id, ({ running }) => !running);
const listsOf = async (id: string) => (await atRest(id)).conditions;
const wantedIn = ({ conditions }: ConditionList) => conditions.filter(isWanted).map(({ what }) => what);
/** The conversation, with what has to hold in place of its box */
async function read(id: string): Promise<string[]> {
  const { messages, conditions } = await atRest(id);
  return messages.map(({ id, role, text }) => {
    return role === "conditions" ? wantedIn(conditions.find((list) => list.id === id)!).join(" | ") : `${role}: ${text}`;
  });
}

const del = (path: string) => app.request(`${ORIGIN}${path}`, { method: "DELETE" });
const lastBody = () => JSON.stringify(azure.requests.at(-1)!.body);
const count = (text: string) => lastBody().split(text).length - 1;
const CHANGED = "The user has changed what has to hold";

test("an expert names what has to hold, and goes on without waiting", { tags: ["DEV-39"] }, async () => {
  const later = { ...name(byTime, { ...byPrices, how: "all prices" }), by: AGAIN };
  const id = await begin([name(byTest, byPrices), later]);
  await say(id, "It fails at the money");
  const [list] = await listsOf(id);
  expect(list!.conditions).toMatchObject([
    { what: ATM, how: byTest.how, from: { user: true } },
    { what: SAME, how: byPrices.how, from: { expert: "sales" } },
  ]);
  const first = ["user: It fails at the money", `${ATM} | ${SAME}`, "assistant: ok"];
  expect(await read(id)).toEqual(first);
  expect(lastBody()).toContain("Go on without waiting");

  // What comes later stands where the first ones were named, also after a restart.
  await say(id, AGAIN);
  const all = [first[0], `${ATM} | ${SAME} | ${FAST}`, "assistant: ok", `user: ${AGAIN}`, "assistant: ok"];
  expect(await read(id)).toEqual(all);
  expect((await listsOf(id))[0]!.conditions).toMatchObject([{}, { how: "all prices" }, { from: { expert: "dev" } }]);
  await restartWith({ words: ["ok"] });
  expect(await read(id)).toEqual(all);
});

test("other work has conditions of its own", { tags: ["DEV-39"] }, async () => {
  const id = await begin([name(byTest), FINISH, { ...name(byTime), by: AGAIN }]);
  await say(id, "It fails at the money");
  await say(id, AGAIN);
  const [first, second] = await listsOf(id);
  expect(wantedIn(first!)).toEqual([ATM]);
  expect(first!.over).toBe(true);
  expect(wantedIn(second!)).toEqual([FAST]);
  expect((await read(id)).filter((text) => [ATM, FAST].includes(text))).toEqual([ATM, FAST]);
  // The first ones are over.
  const [old] = first!.conditions;
  expect((await put(`/api/chats/${id}/conditions/${old!.id}`, { what: SAME })).status).toBe(404);
});

test("the conditions stay as long as the pull request is open", { tags: ["DEV-39"] }, async () => {
  const forge = await startFakeForge();
  const id = await publish(forge);
  await restartWith({
    words: ["ok"],
    calls: [
      name(byTest),
      { ...name(byTime), by: AGAIN },
      { ...name(byTime), by: "Once more" },
    ],
  });
  const finish = () => post(`/api/chats/${id}/finish`, {});
  await say(id, "It fails at the money");
  await finish();
  await say(id, AGAIN);
  await finish();
  expect((await listsOf(id)).map(wantedIn)).toEqual([[ATM, FAST]]);

  Object.assign(forge.pullRequests[0]!, { state: "closed", merged_at: new Date().toISOString() });
  await check(60);
  await say(id, "Once more");
  expect((await listsOf(id)).map(wantedIn)).toEqual([[ATM, FAST], [FAST]]);
});

test("whoever takes over hears of the conditions", { tags: ["DEV-39"] }, async () => {
  const id = await begin([name(byTest, byPrices), { ...name(byTime), by: AGAIN }]);
  await say(id, "It fails at the money");
  await post(`/api/chats/${id}/conditions`, { what: "It works on Mondays" });
  const { id: next } = await (await put(`/api/chats/${id}/lead`, { expert: null })).json();
  await say(next, AGAIN);
  expect(lastBody()).toContain(`- ${SAME} (${byPrices.how})\\n- It works on Mondays\\nSay with name_conditions`);
  expect(count(CHANGED)).toBe(0);
  const { conditions } = await atRest(next);
  expect(conditions.map(wantedIn)).toEqual([[ATM, SAME, "It works on Mondays", FAST]]);
  expect(conditions[0]!.conditions.at(-1)!.from).toEqual({ expert: null });
});

test("the user adds, rewrites and drops conditions", { tags: ["DEV-40"] }, async () => {
  const id = await begin([name(byTest, byPrices, byTime), { ...name(byPrices), by: AGAIN }]);
  expect((await post(`/api/chats/${id}/conditions`, { what: ATM })).status).toBe(404);
  await say(id, "It fails at the money");
  const [list] = await listsOf(id);
  const [atm, same, fast] = list!.conditions;
  const path = `/api/chats/${id}/conditions`;

  expect((await post(path, { what: "  It works\n on Mondays " })).status).toBe(204);
  expect((await put(`${path}/${atm!.id}`, { what: "It ends for each strike" })).status).toBe(204);
  expect((await del(`${path}/${same!.id}`)).status).toBe(204);
  expect((await put(`${path}/${fast!.id}`, { what: " " })).status).toBe(400);
  expect((await del(`${path}/none`)).status).toBe(404);
  const [changed] = await listsOf(id);
  expect(changed!.changed).toBe(true);
  expect(changed!.conditions.filter(isWanted)).toEqual([
    { id: atm!.id, what: "It ends for each strike", from: { user: true } },
    fast,
    { id: expect.any(String), what: "It works on Mondays", from: { user: true } },
  ]);

  // The expert hears of it once, and brings nothing back.
  await say(id, AGAIN);
  const news = `${CHANGED} before this counts as done. They are now:\\n- It ends for each strike\\n- ${FAST} (${byTime.how})\\n- It works on Mondays\\nSay with name_conditions`;
  expect(lastBody()).toContain(news);
  expect(lastBody()).toContain(`The user doesn't want: ${SAME}`);
  expect(count(CHANGED)).toBe(1);
  expect((await listsOf(id)).map(wantedIn)).toEqual([["It ends for each strike", FAST, "It works on Mondays"]]);
  expect((await listsOf(id))[0]!.changed).toBeUndefined();
});

test("the user says how a condition has to be verified", { tags: ["DEV-40"] }, async () => {
  const other = { ...name({ ...byTest, how: "a look at the code" }), by: AGAIN };
  const id = await begin([name(byTest, byPrices), other]);
  await say(id, "It fails at the money");
  const [atm] = (await listsOf(id))[0]!.conditions;
  const path = `/api/chats/${id}/conditions/${atm!.id}`;
  const first = async () => (await listsOf(id))[0]!.conditions[0];

  // What it says already is no change.
  await put(path, { how: byTest.how });
  expect(await first()).toEqual(atm);
  expect((await put(path, { how: " the run\n of last night " })).status).toBe(204);
  expect((await put(path, { what: ATM, how: "both" })).status).toBe(400);
  const wanted = { ...atm, how: "the run of last night", isUsersWay: true };
  expect(await first()).toEqual(wanted);

  // The expert hears of it, and doesn't get to choose another way, also for the same in other words.
  await say(id, AGAIN);
  expect(lastBody()).toContain(`- ${ATM} (as the user wants: the run of last night)\\n- ${SAME} (${byPrices.how})\\nIf you can't verify one as the user wants, say so and why`);
  expect(await first()).toEqual(wanted);
  await put(path, { what: FAST });
  expect(await first()).toEqual({ ...wanted, what: FAST, from: { user: true } });
  await put(path, { how: "" });
  expect(await first()).toEqual({ id: atm!.id, what: FAST, from: { user: true } });
});

test("the same condition stands there only once", { tags: ["DEV-40"] }, async () => {
  const id = await begin([name(byTest, byPrices)]);
  await say(id, "It fails at the money");
  const [atm, same] = (await listsOf(id))[0]!.conditions;
  const path = `/api/chats/${id}/conditions`;
  const wanted = async () => (await listsOf(id)).map(wantedIn);

  await post(path, { what: ATM });
  await put(`${path}/${atm!.id}`, { what: ATM });
  expect((await listsOf(id))[0]!.changed).toBeUndefined();
  await put(`${path}/${atm!.id}`, { what: SAME });
  expect(await wanted()).toEqual([[SAME]]);
  await del(`${path}/${same!.id}`);
  expect(await wanted()).toEqual([[]]);
  await say(id, AGAIN);
  expect(lastBody()).toContain(`${CHANGED} before this counts as done. None is left`);
  await post(path, { what: SAME });
  expect(await wanted()).toEqual([[SAME]]);
});

test("an expert at work hears of a change before it ends its answer", { tags: ["DEV-40"] }, async () => {
  const { promise: until, resolve: release } = Promise.withResolvers<void>();
  const id = await begin([name(byTest)], { words: ["It", " ends"], until });
  await post(`/api/chats/${id}/messages`, { text: "It fails at the money", model: FIRST });
  await watchUntil(id, ({ messages }) => messages.at(-1)?.text === "It");
  await post(`/api/chats/${id}/conditions`, { what: SAME });
  release();
  const { messages, conditions } = await atRest(id);
  expect(lastBody()).toContain(`${CHANGED} before this counts as done. They are now:\\n- ${ATM} (${byTest.how})\\n- ${SAME}`);
  expect(messages.filter(({ role }) => role === "user")).toHaveLength(1);
  expect(conditions[0]!.changed).toBeUndefined();
});

test("an expert that names more hears of a change with the answer", { tags: ["DEV-40"] }, async () => {
  const id = await begin([name(byTest)]);
  await say(id, "It fails at the money");
  await post(`/api/chats/${id}/conditions`, { what: SAME });
  const { conditions } = await host.agent;
  const { conditions: all } = conditions.name(id, [{ what: FAST, how: byTime.how, from: { expert: "dev" } }]);
  expect(all.map(({ what }) => what)).toEqual([ATM, SAME, FAST]);
  expect(conditions.news(id)).toBeNull();
});

test("an expert hears what is wrong with its conditions", { tags: ["DEV-39"] }, async () => {
  const many = Array.from({ length: 21 }, (_, index) => ({ ...byTime, what: `Condition ${index}` }));
  const id = await begin([name({ ...byTest, from: "nobody" }), name(...many)]);
  await say(id, "It fails at the money");
  expect(lastBody()).toContain("is neither user nor you nor the id of an expert");
  expect(lastBody()).toContain("Name at most 20");
  expect(await listsOf(id)).toEqual([]);
});
