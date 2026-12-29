import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { Checkups, newParts } from "../server/checkups.ts";
import type { Checkup, Reason } from "../shared/checkups.ts";
import type { Tests } from "../shared/chat.ts";
import { copies, startFakeForge } from "./fake-forge.ts";
import { write } from "./folders.ts";
import { createChat, get, home, restartWith } from "./harness.ts";
import { addDeveloper, check, FAILED, passTests, PASSED, propose, say } from "./published.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const PLACE = "forge.invalid/acme/pricer";

/** The reasons after changes in one request each, one after the other. `chat` names a request again. */
function count() {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => void vi.useRealTimers());
  const path = join(home, "checkups.json");
  const checkups = new Checkups(path);
  let requests = 0;
  type More = { chat?: string; standing?: Tests["standing"]; seconds?: number | null; unsteady?: string[]; parts?: string[]; failed?: boolean };
  const change = ({ failed = false, chat = `request ${++requests}`, ...more }: More = {}) => {
    vi.advanceTimersByTime(1000);
    const known = { place: PLACE, name: "pricer", chat, expert: "dev", project: null };
    checkups.note({ ...known, standing: "passed", seconds: 10, unsteady: [], parts: [], ...more });
    if (failed) checkups.failed(chat, PLACE);
  };
  const list = (canDo = (_expert: string, _project: string | null) => true) => new Checkups(path).list(canDo);
  const reasons = (): Reason[] => list()[0]?.reasons ?? [];
  const answer = (choice: "ask" | "later" | "never") => {
    vi.advanceTimersByTime(1000);
    checkups.answer(PLACE, choice);
  };
  return { checkups, change, list, reasons, answer };
}

test("a repository without a reason isn't proposed", { tags: ["DEV-34"] }, () => {
  const { change, list, reasons } = count();
  // Each of them can happen once, and a part of the tests is something.
  change({ failed: true });
  change({ unsteady: ["npm test"] });
  for (const standing of ["untested", "untested", "partly"] as const) change({ standing });
  change({ seconds: 900 });
  change({ seconds: null });
  expect(list()).toEqual([]);
  // The same request again is no second one.
  change({ chat: "one", standing: "untested" });
  change({ chat: "one", standing: "untested" });
  change({ chat: "one", standing: "untested" });
  expect(reasons()).toEqual([]);
});

test("checks that fail after the tests have passed are a reason", { tags: ["DEV-34"] }, () => {
  const { checkups, change, reasons } = count();
  change({ failed: true });
  // Everybody knew that this one wasn't tested.
  change({ standing: "partly", failed: true });
  expect(reasons()).toEqual([]);
  change({ chat: "last", failed: true });
  expect(reasons()).toEqual([{ kind: "missed", requests: 2 }]);
  // Corrected in the same request, it has been missed all the same.
  change({ chat: "last" });
  checkups.failed("last", PLACE);
  checkups.failed("another", PLACE);
  expect(reasons()).toEqual([{ kind: "missed", requests: 2 }]);
  vi.advanceTimersByTime(31 * DAY_MS);
  expect(reasons()).toEqual([]);
});

test("tests that nobody runs, or that nobody can rely on, are a reason", { tags: ["DEV-34"] }, () => {
  const { change, reasons, list } = count();
  change({ unsteady: ["npm test"] });
  change({ unsteady: ["npm test", "npm run e2e"] });
  expect(reasons()).toEqual([{ kind: "unsteady", commands: ["npm test", "npm run e2e"] }]);
  for (let i = 0; i < 3; i++) change({ standing: "untested", seconds: null });
  expect(reasons()).toContainEqual({ kind: "untested", requests: 3 });
  change();
  expect(reasons()).not.toContainEqual({ kind: "untested", requests: 3 });
  // Only an expert who is still there can get it.
  expect(list(() => false)).toEqual([]);
});

test("tests that take long, or much longer than before, are a reason", { tags: ["DEV-34"] }, () => {
  const { change, reasons, answer } = count();
  const take = (...times: number[]) => times.forEach((seconds) => change({ seconds }));
  take(20, 30, 30, 30, 55, 900);
  expect(reasons()).toEqual([]);
  // One that took very long says nothing, and nobody minds less than a minute.
  take(65);
  expect(reasons()).toEqual([{ kind: "slow", seconds: 65, before: 30 }]);
  answer("later");
  take(80, 90, 100);
  expect(reasons()).toEqual([]);
  take(290, 310, 320);
  expect(reasons()).toEqual([{ kind: "slow", seconds: 310, before: 90 }]);
  answer("ask");
  // It can't be any quicker. The user knows.
  take(320, 330, 340);
  expect(reasons()).toEqual([]);
  take(700, 700, 700);
  expect(reasons()).toEqual([{ kind: "slow", seconds: 700, before: 330 }]);
});

test("an answer holds until there is a new reason, or for good", { tags: ["DEV-34"] }, () => {
  const { change, reasons, answer } = count();
  const fail = () => change({ failed: true });
  fail();
  change({ failed: true, parts: ["api/go.mod"] });
  expect(reasons()).toEqual([{ kind: "missed", requests: 2 }, { kind: "grown", files: ["api/go.mod"] }]);
  answer("later");
  expect(reasons()).toEqual([]);
  fail();
  expect(reasons()).toEqual([]);
  fail();
  expect(reasons()).toEqual([{ kind: "missed", requests: 2 }]);
  answer("never");
  fail();
  fail();
  expect(reasons()).toEqual([]);
});

test("the app sees which files show a new part of a repository", { tags: ["DEV-34"] }, () => {
  const added = (path: string) => ({ path, added: 1, removed: 0, content: "new file mode 100644\n@@ -0,0 +1 @@\n+{}" });
  const parts = (path: string, others: string[]) => newParts([added(path)], [path, ...others]);
  expect(parts("api/pyproject.toml", ["package.json", "src/a.ts"])).toEqual(["api/pyproject.toml"]);
  expect(parts("backend/package.json", ["frontend/package.json"])).toEqual(["backend/package.json"]);
  expect(parts("package.json", [])).toEqual(["package.json"]);
  // One more of many, a second one for the same folder, and what is no part at all
  expect(parts("packages/c/package.json", ["packages/a/package.json", "packages/b/package.json"])).toEqual([]);
  expect(parts("requirements-dev.txt", ["requirements.txt"])).toEqual([]);
  expect(parts("test/fixtures/one/package.json", [])).toEqual([]);
  expect(parts("pnpm-lock.yaml", ["package.json"])).toEqual([]);
  expect(parts("src/price.ts", ["package.json"])).toEqual([]);
  expect(newParts([{ ...added("go.mod"), content: "@@ -1 +1 @@\n-go 1.24\n+go 1.25" }], ["go.mod"])).toEqual([]);
});

test("the app notices by itself what the tests of a change have missed", { tags: ["DEV-34"] }, async () => {
  const forge = await startFakeForge();
  addDeveloper(forge);
  await restartWith({ words: ["ok"], calls: [{ name: "open_repository", args: { repository: "pricer" } }] });
  const id = await createChat({ expert: "dev" });
  await say(id);
  const place = forge.address.replace(/^\w+:\/\/|\.git$/g, "");
  const before = { place, name: "pricer", chat: "before", expert: "dev", project: null, at: new Date().toISOString() };
  const seen = [{ ...before, standing: "passed", seconds: null, unsteady: [], parts: [], missed: true }];
  write("checkups.json", JSON.stringify({ seen, answers: {} }));

  writeFileSync(join(copies()[0]!, "price.txt"), "1\n");
  writeFileSync(join(copies()[0]!, "go.mod"), "module pricer\n");
  await restartWith({ words: ["ok"], calls: [propose({ title: "Round prices", description: "Not rounded", branch: "round" })] });
  await passTests(id);
  await say(id);
  const grown = { kind: "grown", files: ["go.mod"] };
  const proposed = { name: "pricer", expert: "dev", project: null };
  expect(await get<Checkup[]>("/api/checkups")).toMatchObject([{ ...proposed, reasons: [grown] }]);

  forge.opinions.check_runs = [FAILED, { ...PASSED, status: "in_progress", conclusion: null }];
  await check(1);
  expect(await get<Checkup[]>("/api/checkups")).toMatchObject([{ reasons: [grown] }]);
  forge.opinions.check_runs = [FAILED];
  await check(2);
  expect(await get<Checkup[]>("/api/checkups")).toMatchObject([{ ...proposed, reasons: [{ kind: "missed", requests: 2 }, grown] }]);
});
