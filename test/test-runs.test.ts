import { lstatSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { describeMissing, TestRuns } from "../server/testRuns.ts";
import type { Tests } from "../shared/chat.ts";
import { home } from "./harness.ts";

const PATH = join("src", "price.ts");

/** A copy of a repository with one changed file, and what the app says about its tests */
function makeCopy(name = "pricer") {
  const directory = join(home, "work", "a", name);
  mkdirSync(join(directory, "src"), { recursive: true });
  writeFileSync(join(directory, PATH), "1\n");
  const copy = { name, place: `forge.invalid/acme/${name}`, directory };
  const runs = new TestRuns();
  const look = (named: string[], more: { missing?: string; paths?: string[]; others?: (typeof copy)[] } = {}): Tests => {
    const { missing, paths = [PATH], others = [] } = more;
    return runs.look("a", { copy, copies: [copy, ...others], paths, named, missing });
  };
  // It ends clearly after the file was written, as tests do.
  const run = (command: string, exitCode = 0) => runs.note("a", { command, exitCode }, Date.now() + 1000);
  return { copy, runs, look, run, inCopy: (command: string) => run(`cd "${directory}" && ${command}`) };
}

test("the app knows how the tests of a change ended", { tags: ["DEV-26"] }, () => {
  const { copy, runs, look, run, inCopy } = makeCopy();
  expect(look([])).toEqual({ standing: "untested", tried: [] });
  expect(look(["npm test"])).toEqual({ standing: "untested", tried: [{ command: "npm test", result: "not-run" }] });
  run(`cd "${copy.directory}" && npm test`, 2);
  expect(look(["npm test"]).tried).toEqual([{ command: "npm test", result: "failed", exitCode: 2 }]);
  runs.note("a", { command: `cd "${copy.directory}" && npm test`, exitCode: null });
  expect(look(["npm test"])).toEqual({ standing: "untested", tried: [{ command: "npm test", result: "stopped" }] });
  // The last time counts. The expert can name the command with its folder, too, or a part of it.
  inCopy("npm run typecheck && npm test");
  const passed = [{ command: "npm test", result: "passed" }];
  expect(look(["npm test"])).toEqual({ standing: "passed", tried: passed });
  expect(look([`cd "${copy.directory}" && npm test`, "npm test"])).toEqual({ standing: "passed", tried: passed });
  expect(look(["npm test", "npm run lint"])).toMatchObject({ standing: "partly" });
  expect(look(["npm test"], { missing: "No browser here" })).toMatchObject({ standing: "partly", said: "No browser here" });
});

test("the expert hears what is wrong with the tests, and nothing else", { tags: ["DEV-26"] }, () => {
  const { look, inCopy } = makeCopy();
  inCopy("npm test");
  const reasons = (...args: Parameters<typeof look>) => describeMissing(look(...args)).split("\n").slice(1, -1);
  expect(reasons([])).toEqual(["- tests names no command"]);
  expect(reasons(["npm test", "npm run lint"])).toEqual(["- npm run lint: has not run in this copy, or was still running"]);
  expect(reasons(["npm test"], { missing: "No linter" })).toEqual(["- untested says: No linter"]);
  expect(reasons([], { missing: "No browser" })).toEqual(["- tests names no command", "- untested says: No browser"]);
});

test("tests count only for the files as they are", { tags: ["DEV-26"] }, () => {
  const { copy, runs, look } = makeCopy();
  const result = (path = PATH) => look(["npm test"], { paths: [path] }).tried[0]!.result;
  const runAt = (time: number) => runs.note("a", { command: `cd "${copy.directory}" && npm test`, exitCode: 0 }, time);
  runAt(Date.now() - 60_000);
  expect(result()).toBe("outdated");
  // The time of a file has fractions of a millisecond, that of the clock hasn't.
  runAt(Math.floor(lstatSync(join(copy.directory, PATH)).ctimeMs));
  expect(result()).toBe("passed");

  // A new name and a file that is gone count, too, although neither changes what a file holds.
  runAt(Date.now() - 60_000);
  const moved = join("src", "cost.ts");
  renameSync(join(copy.directory, PATH), join(copy.directory, moved));
  expect(result(moved)).toBe("outdated");
  rmSync(join(copy.directory, "src"), { recursive: true });
  expect(result()).toBe("outdated");
});

test("a command that can hide a failure says nothing", { tags: ["DEV-26"] }, () => {
  const { look, inCopy } = makeCopy();
  const resultOf = (command: string) => {
    inCopy(command);
    return look([command]).tried[0]!.result;
  };
  const hides = ["npm test | tail -20", "npm test || true", "npm test; echo done", "npm test\necho done", "npm test &", "npm test 2>&1 | tee a.log"];
  for (const command of hides) expect(resultOf(command), command).toBe("hidden");
  const clear = [
    "npm test",
    "npm run typecheck && npm test",
    "npm test > /tmp/a.log 2>&1",
    "npm test &> /tmp/a.log",
    "npx vitest -t 'a | b; c'",
    "set -o pipefail; npm test 2>&1 | tail -20",
    "set -eo pipefail && npm test | tail -20",
  ];
  for (const command of clear) expect(resultOf(command), command).toBe("passed");
});

test("tests in another copy don't count", { tags: ["DEV-26"] }, () => {
  const { copy, look, run } = makeCopy();
  const { copy: other } = makeCopy("stock");
  const result = () => look(["npm test"], { others: [other] }).tried[0]!.result;
  run(`cd "${other.directory}" && npm test`);
  run("npm test");
  expect(result()).toBe("not-run");
  // With one copy, `cd` can have come before.
  expect(look(["npm test"]).tried[0]!.result).toBe("passed");
  run(`cd "${copy.directory}" && npm test`);
  expect(result()).toBe("passed");
});

test("texts and pictures need no tests", { tags: ["DEV-26"] }, () => {
  const { look } = makeCopy();
  expect(look([], { paths: ["README.md", "docs/a.PNG"] })).toEqual({ standing: "unneeded", tried: [] });
  // Tests can read this one.
  expect(look([], { paths: ["README.md", "prices.txt"] }).standing).toBe("untested");
});

test("a change goes back once, until the user has seen it", { tags: ["DEV-26"] }, () => {
  const runs = new TestRuns();
  const back = () => ["a", "a", "b"].map((id) => runs.sendsBack(id, "forge.invalid/acme/pricer"));
  expect(back()).toEqual([true, false, true]);
  runs.close("a", "forge.invalid/acme/pricer");
  runs.forget("b");
  expect(back()).toEqual([true, false, true]);
});
