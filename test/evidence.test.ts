import { writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { standingOf, type Condition, type EvidenceDetails } from "../shared/conditions.ts";
import { startFakeForge } from "./fake-forge.ts";
import { app, get, ORIGIN, put, restartWith, watchUntil } from "./harness.ts";
import { propose, requestOf, say } from "./published.ts";
import { begin, copy, CUT, REST, run, search, setPrice, verify, work } from "./verified.ts";

const all = async (id: string) => (await watchUntil(id, ({ running }) => !running)).conditions[0]!.conditions;
const standings = (conditions: Condition[]) => conditions.map(standingOf);
const until = (id: string, ...wanted: string[]) =>
  watchUntil(id, ({ conditions }) => String(standings(conditions[0]!.conditions)) === String(wanted));
const read = (condition: Condition | undefined, index: number) =>
  get<EvidenceDetails>(`/api/evidence/${condition!.evidence!.at(index)!.id}`);

test("a condition holds only by what the app has seen itself", { tags: ["DEV-41", "DEV-42"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  const [none, words, missing, wrong, failed, passed] = await work(
    id,
    verify("The moon is round", { commands: [search("2")] }),
    verify(CUT, {}),
    verify(CUT, { commands: [search("2")] }),
    run(search("3")),
    verify(CUT, { commands: [search("3")] }),
    verify(CUT, { holds: false, said: "There is no 3", commands: [search("3")] }),
    run(search("2")),
    verify(CUT, { commands: [search("2")] }),
  );
  expect(none).toContain(`There is no such condition. They are now:\n- ${CUT} (a search)`);
  expect(words).toContain("Words alone show nothing");
  expect(missing).toContain(`This doesn't show that it holds:\n- ${search("2")}: has not run in this copy`);
  expect(wrong).toContain(`- ${search("3")}: failed with exit code 1`);
  expect(failed).toContain(`Find the cause and correct it, not the condition. Still to verify:\n- ${CUT} (a search): didn't hold`);
  expect(passed).toBe(`Still to verify:\n- ${REST} (a search)`);

  const [cut, rest] = await all(id);
  expect(standings([cut!, rest!])).toEqual(["verified", "open"]);
  expect(cut!.evidence).toMatchObject([{ holds: false, said: "There is no 3" }, { holds: true, said: "Found it" }]);
  expect(await read(cut, 0)).toMatchObject({ ran: [{ command: search("3"), exitCode: 1 }], pictures: [] });
  const { ran } = await read(cut, 1);
  expect(ran).toMatchObject([{ command: search("2"), exitCode: 0, output: expect.stringMatching(/^price\.txt:2:2$/m) }]);
  expect(cut!.evidence![1]!.at).toBe(new Date(ran[0]!.endedAt).toISOString());

  // It is there after a restart, and gone with the conversation.
  await restartWith({ words: ["ok"] });
  expect(await all(id)).toEqual([cut, rest]);
  expect((await read(cut, 1)).ran).toEqual(ran);
  expect((await app.request(`${ORIGIN}/api/evidence/x%2f..%2f../requests`)).status).toBe(404);
  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE", headers: { origin: ORIGIN } });
  expect((await app.request(`${ORIGIN}/api/evidence/${cut!.evidence![1]!.id}`)).status).toBe(404);
});

test("a command that looked at nothing shows nothing", { tags: ["DEV-41"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  writeFileSync(copy("price.test.cjs"), 'require("node:test").test("rounds", () => {});\n');
  const all = "node --test --test-reporter=tap";
  const none = `${all} --test-name-pattern=cuts`;
  const calls = [all, none, "echo ok"].flatMap((command) => [run(command), verify(CUT, { commands: [command] })]);
  const [passed, empty, nothing] = await work(id, ...calls);
  expect(passed).toBe(`Still to verify:\n- ${REST} (a search)`);
  expect(empty).toContain(`- ${none}: ran no test at all`);
  expect(nothing).toContain("- echo ok: ends well whatever the code does");
});

test("evidence leaves secrets out", { tags: ["DEV-42"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice(`price of ghp_${"aZ3kQ9xW".repeat(5)}`);
  await work(id, run(search("price")), verify(CUT, { commands: [search("price")] }));
  const [cut] = await all(id);
  expect((await read(cut, 0)).ran[0]!.output).toContain("price.txt:2:price of …");
});

test("evidence counts only for the files that it is about", { tags: ["DEV-41"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  await work(id, run(search("2")), verify(CUT, { commands: [search("2")] }), run(search("one")), verify(REST, { commands: [search("one")] }));
  expect(standings(await all(id))).toEqual(["verified", "verified"]);

  // The user sees at once that something has changed since, and the expert when it verifies the next one.
  setPrice("4");
  await until(id, "outdated", "outdated");
  const [old, next] = await work(id, verify(CUT, { commands: [search("2")] }), run(search("4")), verify(CUT, { commands: [search("4")] }));
  expect(old).toContain("has not run in this copy");
  expect(next).toBe(`Still to verify:\n- ${REST} (a search): verify it again, because the files have changed since`);
  await until(id, "verified", "outdated");

  // They are again as they were then.
  setPrice("2");
  await until(id, "outdated", "verified");
});

test("evidence stays valid once the change is published", { tags: ["DEV-41"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  const change = propose({ title: "Round", description: "Rounded", branch: "round" });
  // What ran before the last change says nothing, also if nothing is different any more from what was published.
  const early = { commands: [search("one")] };
  const [, , , late, lateFailure] = await work(
    id,
    ...[run(search("one")), run(search("2")), verify(CUT, { commands: [search("2")] })],
    { name: "edit", args: { path: copy("price.txt"), old_str: "three", new_str: "3" } },
    ...[change, verify(REST, early), verify(REST, { ...early, holds: false })],
  );
  const problem = `- ${search("one")}: ran before the last change of the files`;
  expect(late).toContain(`This doesn't show that it holds:\n${problem}`);
  expect(lateFailure).toContain(`This doesn't show anything about the files as they are:\n${problem}`);
  expect(standings(await all(id))).toEqual(["outdated", "open"]);
  await work(id, run(search("2")), verify(CUT, { commands: [search("2")] }), change);
  expect(standings(await all(id))).toEqual(["verified", "open"]);
  expect((await requestOf(id)).pullRequests).toHaveLength(1);
});

test("evidence goes with a condition that the user changes, and to whoever takes over", { tags: ["DEV-41"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  await work(id, run(search("2")), ...[CUT, REST].map((what) => verify(what, { commands: [search("2")] })));
  const [cut] = await all(id);
  await put(`/api/chats/${id}/conditions/${cut!.id}`, { what: "Each price is a number" });
  await until(id, "open", "verified");
  const { id: next } = await (await put(`/api/chats/${id}/lead`, { expert: null })).json();
  await say(next);
  const [, rest] = await all(next);
  expect(standingOf(rest!)).toBe("verified");
  expect((await read(rest, -1)).ran).toHaveLength(1);

  // The user wants to have it verified in another way.
  await put(`/api/chats/${next}/conditions/${rest!.id}`, { how: "a comparison" });
  await until(next, "open", "open");
});
