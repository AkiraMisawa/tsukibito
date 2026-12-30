import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { waysOf } from "../server/evidence.ts";
import { describeKnownWays, KnownWays } from "../server/knownWays.ts";
import type { KnownWay } from "../shared/knownWays.ts";
import { startFakeForge, type FakeForge } from "./fake-forge.ts";
import { addExpert, write } from "./folders.ts";
import { app, createChat, FIRST, get, home, host, ORIGIN, post, put, restartWith, watchUntil } from "./harness.ts";
import { propose, say } from "./published.ts";
import { begin, CUT, REST, run, search, setPrice, verify, work } from "./verified.ts";

// How conditions were verified, for the next request in the same repository.

const DAY_MS = 24 * 60 * 60 * 1000;
const PRICER = "forge.invalid/acme/pricer";
const CHANGE = { title: "Make the price a number", description: "It was a word", branch: "number" };
const USERS = "Look for the 2 in price.txt, and at nothing else";

const known = () => get<KnownWay[]>("/api/known-ways");
const conditionsOf = async (id: string) => (await watchUntil(id, ({ running }) => !running)).conditions[0]!.conditions;

/** The first of two conditions has to be verified as the user says. Both hold, and the user lets the change through, or not. */
async function change(forge: FakeForge, decision: "once" | "deny" = "once"): Promise<string> {
  const id = await begin(forge);
  const [cut] = await conditionsOf(id);
  await put(`/api/chats/${id}/conditions/${cut!.id}`, { how: USERS });
  setPrice("2");
  const show = (what: string, text: string) => [run(search(text)), verify(what, { commands: [search(text)] })];
  await restartWith({ words: ["ok"], calls: [...show(CUT, "2"), ...show(REST, "three"), propose(CHANGE)] });
  await post(`/api/chats/${id}/messages`, { text: "Go", model: FIRST });
  const { approvals } = await watchUntil(id, (state) => state.approvals.length > 0);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision });
  await conditionsOf(id);
  return id;
}

test("the next request in a repository learns how conditions were verified there", { tags: ["DEV-48"] }, async () => {
  const forge = await startFakeForge();
  await change(forge);
  expect(await known()).toMatchObject([
    { what: CUT, how: USERS, commands: [search("2")], isUsersWay: true, uses: 1 },
    { what: REST, how: "a search", commands: [search("three")], uses: 1 },
  ]);

  const next = await createChat({ project: "move", expert: "dev" });
  await say(next, "Hello");
  const [text] = await work(next, { name: "open_repository", args: { repository: "pricer" } });
  expect(text).toContain(
    `The user wants conditions verified like this wherever it fits. Then give how in the same words:\n- ${USERS}: ${search("2")} (for "${CUT}")`,
  );
  expect(text).toContain(`Use a better way if you find one:\n- a search: ${search("three")} (for "${REST}")`);

  // The expert takes over the words of the user, so it stays their way.
  const named = [
    { what: "The third price is a number", how: USERS, from: "you" },
    { what: "Nothing else is different", how: "a search", from: "you" },
  ];
  await work(next, { name: "name_conditions", args: { conditions: named } });
  expect((await conditionsOf(next)).map(({ how, isUsersWay }) => [how, isUsersWay])).toEqual([
    [USERS, true],
    ["a search", undefined],
  ]);
  const others = named.map((one) => ({ ...one, how: "a glance" }));
  await work(next, { name: "name_conditions", args: { conditions: others } });
  expect((await conditionsOf(next)).map(({ how }) => how)).toEqual([USERS, "a glance"]);
  // It also stays their way if the expert finds only later that it fits.
  await work(next, { name: "name_conditions", args: { conditions: [{ ...named[1], how: USERS }] } });
  expect((await conditionsOf(next)).map(({ isUsersWay }) => isUsersWay)).toEqual([true, true]);

  const [users] = await known();
  const asUser = { method: "DELETE", headers: { origin: ORIGIN } };
  expect((await app.request(`${ORIGIN}/api/known-ways/${users!.id}`, asUser)).status).toBe(204);
  expect((await known()).map(({ what }) => what)).toEqual([REST]);
});

test("nothing is learned from a change that the user declines", { tags: ["DEV-48"] }, async () => {
  await change(await startFakeForge(), "deny");
  expect(await known()).toEqual([]);
});

test("only what has shown that a condition holds is a way for others", { tags: ["DEV-48"] }, async () => {
  addExpert("dev", "Developer");
  write("projects/move/PROJECT.md", "---\nname: Move the prices\n---\n");
  const agent = await host.agent;
  const id = await createChat({ project: "move", expert: "dev" });
  const ran = { command: "npm test", exitCode: 0, endedAt: 1, output: "" };
  const condition = (what: string, details: object, more: object = {}) => ({
    ...{ id: what, what, how: `the way for ${what}`, from: { user: true as const } },
    evidence: [{ id: `${id}/${agent.evidence.save(id, { ran: [ran], pictures: [], ...details })}`, holds: true, said: "", at: "", files: {}, ...more }],
  });
  const all = [
    condition("here", { ran: [{ ...ran, in: "pricer" }] }),
    condition("the only copy", {}),
    condition("pictures", { ran: [] }),
    condition("another repository", { ran: [ran, { ...ran, in: "rates" }] }),
    condition("outdated", {}, { outdated: true }),
    condition("wrong", {}, { holds: false }),
    condition("the user has looked", {}, { byUser: true }),
    { ...condition("nobody has said how", {}), how: undefined },
  ];
  expect(waysOf(agent, all, "pricer")).toEqual([
    { what: "here", how: "the way for here", commands: ["npm test"] },
    { what: "the only copy", how: "the way for the only copy", commands: ["npm test"] },
    { what: "pictures", how: "the way for pictures", commands: [] },
  ]);
});

/** What was learned, by conversations with these ids */
function learn() {
  const read = () => new KnownWays(join(home, "known-ways.json"));
  const ways = read();
  const use = (what: string, how: string, command: string | null, more: { chat?: string; isUsersWay?: true; place?: string } = {}) => {
    const { chat = "a", place = PRICER, ...rest } = more;
    ways.used(chat, place, [{ what, how, commands: command === null ? [] : [command], ...rest }]);
  };
  /** In short */
  const list = (place = PRICER) => read().for(place).map(({ what, how, commands, isUsersWay, uses }) => [what, how, commands.join(), isUsersWay ? "user" : "", uses].join(" | "));
  return { ways, read, use, list };
}

test("what an expert does never replaces what the user has said", { tags: ["DEV-48"] }, () => {
  const { ways, use, list } = learn();
  use("The prices stay", "compare all prices", "node compare.mjs", { isUsersWay: true });
  use("The prices stay", "look at one price", "git grep 2", { chat: "b" });
  expect(list()).toEqual(["The prices stay | compare all prices | node compare.mjs | user | 1"]);
  // The same in other words, for something else
  use("The rates stay", "a comparison", "node compare.mjs", { chat: "c" });
  expect(list()).toEqual(["The rates stay | compare all prices | node compare.mjs | user | 2"]);
  // Another way of the user stands beside it, and an expert that does one of them changes nothing about the other.
  use("It is quick", "time 200 runs", "node time.mjs", { isUsersWay: true, chat: "d" });
  use("It is quick", "a comparison", "node compare.mjs", { chat: "e" });
  expect(list().toSorted()).toEqual([
    "It is quick | time 200 runs | node time.mjs | user | 1",
    "The rates stay | compare all prices | node compare.mjs | user | 2",
  ]);

  // The user wants it in another way now.
  use("It is quick", "time 500 runs", "node time.mjs 500", { isUsersWay: true, chat: "f" });
  expect(list()).toContain("It is quick | time 500 runs | node time.mjs 500 | user | 2");
  expect(list()).toHaveLength(2);
  expect(ways.isUsersWay([PRICER], "time 500 runs")).toBe(true);
  expect(ways.isUsersWay(["forge.invalid/acme/rates"], "time 500 runs")).toBe(false);
  // The user takes over what an expert has found.
  use("It builds", "the build", "npm run build", { chat: "g" });
  expect(ways.isUsersWay([PRICER], "the build")).toBe(false);
  use("It builds", "the build", "npm run build", { chat: "h", isUsersWay: true });
  expect(list()).toContain("It builds | the build | npm run build | user | 2");
});

test("experts get what has helped most, and what was used last", { tags: ["DEV-48"] }, () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T00:00:00Z") });
  const { read, use, list } = learn();
  use("The tests pass", "the tests", "npm test");
  // Counted once for each conversation
  use("The tests pass", "the tests", "npm test");
  expect(list()).toEqual(["The tests pass | the tests | npm test |  | 1"]);
  use("All tests pass", "all of them", "npm test", { chat: "b" });
  expect(list()).toEqual(["All tests pass | all of them | npm test |  | 2"]);
  // The same words for something else are another way, unless nothing ran.
  use("The page opens", "the tests", "npm run screens");
  vi.setSystemTime(Date.now() - 1000);
  use("The page is quick", "a look at the page", null);
  use("The page is empty", "a look at the page", null, { chat: "b" });
  expect(list().map((line) => line.split(" | ")[0])).toEqual(["All tests pass", "The page is empty", "The page opens"]);

  for (let number = 1; number <= 9; number += 1) {
    vi.setSystemTime(Date.now() + 1000);
    use(`Condition ${number}`, `way ${number}`, `node ${number}.mjs`);
  }
  expect(list().map((line) => line.split(" | ")[0])).toEqual([
    ...["All tests pass", "The page is empty"],
    ...[9, 8, 7, 6, 5, 4].map((number) => `Condition ${number}`),
  ]);
  // What the user has said needs no place of theirs, and all of it stays.
  for (let number = 1; number <= 9; number += 1) use(`Wish ${number}`, `wish ${number}`, null, { isUsersWay: true });
  expect(list()).toHaveLength(9);
  use("The rates are right", "the tests", "npm test", { place: "forge.invalid/acme/rates" });
  expect(list()).toHaveLength(9);
  expect(list("forge.invalid/acme/rates")).toHaveLength(1);

  vi.setSystemTime(Date.now() + 91 * DAY_MS);
  expect(read().all).toHaveLength(9);
  expect(describeKnownWays(read().all)).toEqual([expect.stringMatching(/^The user wants.*\n(- wish \d \(for "Wish \d"\)\n?){9}$/)]);
  expect(describeKnownWays([])).toEqual([]);
});

test("nothing secret and nothing long is kept", { tags: ["DEV-48"] }, () => {
  const { use, list } = learn();
  const secret = `password = "${"kJ8s0pLq2x".repeat(2)}"`;
  use("It signs in", "a sign-in", `curl -d '${secret}' localhost`);
  use(`It signs in with ${secret}`, "a sign-in", "npm test");
  use("It signs in", "a script", `node -e "${"1;".repeat(200)}"`);
  use("It signs in", "a script", "node <<X\n1\nX");
  expect(list()).toEqual([]);
  use("It signs in", "sign in at the test server", `curl -d '${secret}' localhost`, { isUsersWay: true });
  expect(list()).toEqual(["It signs in | sign in at the test server |  | user | 1"]);
});
