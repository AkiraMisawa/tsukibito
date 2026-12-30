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
  const run = (command: string, exitCode = 0, output = "") =>
    runs.note("a", { command, exitCode, output }, [copy], Date.now() + 1000);
  return { copy, runs, look, run, inCopy: (command: string, output = "") => run(`cd "${directory}" && ${command}`, 0, output) };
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
  const runAt = (time: number) => runs.note("a", { command: `cd "${copy.directory}" && npm test`, exitCode: 0 }, [copy], time);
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

test("what shows that something holds is about the files of all copies", { tags: ["DEV-41"] }, () => {
  const pricer = makeCopy();
  const { copy, runs } = pricer;
  const { copy: page } = makeCopy("page");
  const copies = [copy, page];
  const find = (command: string, ...changed: (typeof copy)[]) => {
    const changes = copies.map((one) => ({ copy: one, copies, paths: changed.includes(one) ? [PATH] : [] }));
    return runs.find("a", [command], changes)[0]!;
  };
  const note = (command: string, more: { output?: string; time?: number; exitCode?: number | null } = {}) => {
    const { output = "", time = Date.now() + 1000, exitCode = 0 } = more;
    runs.note("a", { command, exitCode, output }, copies, time);
  };
  const run = `cd "${copy.directory}" && npm test`;
  note(run, { output: "\x1b[32m2 passed\x1b[0m\n" });
  // It is found by its whole text, too, and shown without the folder on this computer.
  const passed = { tried: { command: "npm test", result: "passed" }, run: { command: "npm test", output: "2 passed" } };
  for (const command of [run, "npm test"]) expect(find(command, copy, page)).toMatchObject(passed);
  expect(find("npm run lint")).toEqual({ tried: { command: "npm run lint", result: "not-run" } });

  // A change of the one after the run can matter to the other.
  note(run, { time: Date.now() - 60_000 });
  expect(find("npm test").tried.result).toBe("passed");
  expect(find("npm test", page).tried.result).toBe("outdated");
  note(run, { exitCode: null });
  expect(find("npm test")).toEqual({ tried: { command: "npm test", result: "stopped" } });

  // A command somewhere else belongs to none of them.
  note("curl -f http://localhost:8000/prices");
  expect(find("curl -f http://localhost:8000/prices", copy).tried.result).toBe("passed");
});

test("only the end of a long output is kept, also of one in a file", { tags: ["DEV-41"] }, () => {
  const { copy, runs, inCopy } = makeCopy();
  const outputOf = (command: string) => runs.find("a", [command], [{ copy, copies: [copy], paths: [] }])[0]!.run;
  const long = Array.from({ length: 5000 }, (_, index) => `line ${index}`).join("\n");
  inCopy("npm test", long);
  const { output, cut } = outputOf("npm test")!;
  expect(output.length).toBeLessThanOrEqual(20_000);
  expect(output).toMatch(/^line \d+\n[^]*line 4999$/);
  expect(cut).toBe(true);
  writeFileSync(join(copy.directory, "out.txt"), "2 passed\n");
  inCopy("npm run all > out.txt");
  expect(outputOf("npm run all > out.txt")).toMatchObject({ output: "2 passed", cut: undefined });
});

test("a change that is published leaves no difference, but what ran before it still says nothing", { tags: ["DEV-41"] }, () => {
  const { copy, runs, look } = makeCopy();
  const find = () => runs.find("a", ["npm test"], [{ copy, copies: [copy], paths: [] }])[0]!.tried.result;
  runs.note("a", { command: "npm test", exitCode: 0 }, [copy], Date.now() - 60_000);
  expect(find()).toBe("passed");
  look(["npm test"]);
  expect(find()).toBe("outdated");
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

test("a run without any test doesn't count as passed", { tags: ["DEV-26"] }, () => {
  const { copy, look, inCopy } = makeCopy();
  const resultOf = (output: string, command = "npm test") => {
    inCopy(command, output);
    return look([command]).tried[0]!.result;
  };
  // As these programs write it. All of them end with exit code 0.
  const none = {
    vitest: " Test Files  1 skipped (1)\n      Tests  1 skipped (1)\n   Start at  06:28:59",
    "vitest in colour": "\x1b[2m      Tests \x1b[22m \x1b[33m1 skipped\x1b[39m (1)",
    "vitest without files": "No test files found, exiting with code 0",
    jest: "Test Suites: 1 skipped, 0 of 1 total\nTests:       2 skipped, 2 total\nSnapshots:   0 total",
    "jest without files": "No tests found, exiting with code 0",
    "node --test": "# Subtest: a\nok 1 - a # SKIP\n1..1\n# tests 1\n# suites 0\n# pass 0\n# fail 0\n# skipped 1",
    "node with a pattern": "TAP version 13\n1..0\n# Subtest: a.test.js\nok 1 - a.test.js\n1..1\n# tests 1\n# suites 0\n# pass 1",
    playwright: "Running 1 test using 1 worker\n\n  -  1 a.spec.ts:2:6 › a\n\n  1 skipped",
    mocha: "  - b\n\n  0 passing (1ms)\n  1 pending",
    pytest: "collected 2 items\n\ntest_a.py ss    [100%]\n\n===== 2 skipped in 0.08s =====",
    "pytest -q": "ss      [100%]\n2 skipped in 0.01s",
    unittest: "s\n-----\nRan 1 test in 0.000s\n\nOK (skipped=1)",
    go: "ok  \tpricer\t0.002s [no tests to run]\n?   \tpricer/none\t[no test files]",
    cargo: "running 0 tests\n\ntest result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 1 filtered out; finished in 0.01s",
    dotnet: "Test run summary: Passed!\n\n  total: 1\n  failed: 0\n  succeeded: 0\n  skipped: 1\n  duration: 1s 071ms",
    "older dotnet": "No test matches the given testcase filter `Nothing` in /work/a/bin/Pricer.Tests.dll",
    maven: "[INFO] Tests run: 1, Failures: 0, Errors: 0, Skipped: 1",
    ctest: "Test project /work/a\nNo tests were found!!!",
    googletest: "[==========] 0 tests from 0 test suites ran. (0 ms total)\n[  PASSED  ] 0 tests.",
  };
  for (const [program, output] of Object.entries(none)) expect(resultOf(output), program).toBe("empty");
  const some = {
    vitest: " Test Files  1 passed (1)\n      Tests  28 passed | 85 skipped (113)",
    jest: "Test Suites: 1 passed, 1 total\nTests:       1 skipped, 1 passed, 2 total",
    "node --test": "# Subtest: a\nok 1 - a\n1..1\n# tests 1\n# suites 0\n# pass 1",
    "node with a script": "TAP version 13\n# Subtest: b.test.js\nok 1 - b.test.js\n1..1\n# tests 1\n# suites 0\n# pass 1",
    playwright: "  1 skipped\n  3 passed (2.1s)",
    mocha: "  1 passing (2ms)\n  1 pending",
    pytest: "===== 2 passed, 1 skipped in 0.03s =====",
    "expected to fail": "===== 1 xfailed in 0.03s =====",
    unittest: "Ran 3 tests in 0.000s\n\nOK (skipped=1)",
    go: "ok  \tpricer\t(cached)\n?   \tpricer/none\t[no test files]",
    cargo: "test result: ok. 1 passed; 0 failed;\n\n   Doc-tests pricer\n\ntest result: ok. 0 passed; 0 failed;",
    dotnet: "Test run summary: Passed!\n\n  total: 4\n  failed: 0\n  succeeded: 3\n  skipped: 1\n  duration: 1s 071ms",
    "older dotnet": "Passed!  - Failed:     0, Passed:     3, Skipped:     0, Total:     3, Duration: 9 ms",
    maven: "[INFO] Tests run: 3, Failures: 0, Errors: 0, Skipped: 1",
    ctest: "100% tests passed, 0 tests failed out of 1",
    googletest: "[  PASSED  ] 2 tests.",
    // Then nobody knows, and the exit code counts.
    "another program": "All good",
  };
  for (const [program, output] of Object.entries(some)) expect(resultOf(output), program).toBe("passed");

  // Experts send long outputs to a file, in the copy or elsewhere.
  writeFileSync(join(copy.directory, "a.log"), none.vitest);
  for (const command of ["npm test > a.log 2>&1", "npm test &> 'a.log'", `npm test >> "${join(copy.directory, "a.log")}"`]) {
    expect(resultOf("", command), command).toBe("empty");
  }
  for (const command of ["npm test 2> a.log", "npm test > b.log", "npm test > src"]) {
    expect(resultOf("", command), command).toBe("passed");
  }
  // A type check that ran with it has done its work.
  inCopy("npm run typecheck && npm test", none.vitest);
  expect(look(["npm run typecheck", "npm test"]).tried.map(({ result }) => result)).toEqual(["passed", "empty"]);
});

test("a command that tests nothing doesn't count as passed", { tags: ["DEV-26"] }, () => {
  const { look, inCopy } = makeCopy();
  const resultOf = (command: string) => {
    inCopy(command);
    return look([command]).tried[0]!.result;
  };
  const shows = ["echo ok", "true", "git status", "git -c a=b diff", "cat price.ts && ls", "sed -n 1,9p a", "npx jest --version", "env"];
  for (const command of shows) expect(resultOf(command), command).toBe("no-test");
  const compares = ["diff old.csv new.csv", "git diff --exit-code", "env TZ=UTC npm test", "echo start && npm test", "./true-price --all"];
  for (const command of compares) expect(resultOf(command), command).toBe("passed");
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

test("the app measures the tests of a change, and sees when they end in two ways", { tags: ["DEV-35"] }, () => {
  const { copy, runs, look } = makeCopy();
  let time = Date.now() - 60_000;
  const run = (text: string, exitCode: number | null, seconds?: number) => {
    runs.note("a", { command: `cd "${copy.directory}" && ${text}`, exitCode, seconds }, [copy], time++);
  };
  const measure = (...named: string[]) => runs.measure("a", { copy, copies: [copy], paths: [PATH] }, look(named));
  // With other files than now, nothing counts.
  run("npm test", 1, 50);
  run("npm test", 0, 50);
  expect(measure("npm test")).toEqual({ seconds: null, unsteady: [] });
  time = Date.now() + 1000;
  // Something has happened in between each time: another command, or the sandbox.
  run("npm test", 1, 50);
  run("npm ci", 0, 20);
  run("npm test", 0, 40.4);
  run("npm test", null);
  run("npm test", 0, 40.4);
  run("npm run lint", 0, 2);
  expect(measure("npm test", "npm run lint")).toEqual({ seconds: 42, unsteady: [] });
  run("npm run e2e", 1);
  runs.interrupt("a", time++);
  run("npm run e2e", 0);
  // How long that took isn't known.
  expect(measure("npm test", "npm run e2e")).toEqual({ seconds: null, unsteady: [] });
  run("npm run lint", 1, 2);
  run("npm run lint", 0, 3);
  expect(measure("npm test", "npm run lint")).toEqual({ seconds: 43, unsteady: ["npm run lint"] });
});
