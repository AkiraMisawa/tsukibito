import { homedir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { describeSolutions, Solutions } from "../server/solutions.ts";
import type { Way } from "../shared/solutions.ts";
import { home } from "./harness.ts";

const copyOf = (name: string) => ({ name, place: `forge.invalid/acme/${name}`, directory: join("/work", "a", name) });
const COPY = copyOf("pricer");
const DENIED = "Error: EPERM: operation not permitted, mkdir '/opt/shared'";

/** What was learned in conversations whose commands ended like that */
function learn(isAllowed = (_: string) => false) {
  const path = join(home, "solutions.json");
  // Each conversation has a model of its own.
  const read = () => new Solutions(path, ({ target }) => isAllowed(target), (chat) => `model-${chat}`);
  const solutions = read();
  const run = (command: string, more: { output?: string; exitCode?: number; sandboxed?: boolean; chat?: string; copies?: (typeof COPY)[] } = {}) => {
    const { output = "", exitCode = output ? 1 : 0, sandboxed = true, chat = "a", copies = [COPY] } = more;
    solutions.note(chat, { command, output, exitCode, sandboxed }, copies);
  };
  /** One command is stopped, and then this one ends well. */
  const after = (stopped: string, command: string, chat = "a") => {
    run(stopped, { output: DENIED, chat });
    run(command, { chat });
  };
  const ways = (place = COPY.place): Way[] =>
    solutions.for(place).map(({ id: _, repository: _repository, model: _model, since: _since, last: _last, uses: _uses, ...way }) => way);
  return { solutions, read, run, after, ways };
}

test("the app sees what has got a command past the sandbox", { tags: ["DEV-28"] }, () => {
  const { solutions, run, after, ways } = learn();
  after("uv run pytest", "UV_CACHE_DIR=.uv uv run pytest");
  expect(ways()).toEqual([{ kind: "instead", command: "uv run pytest", instead: "UV_CACHE_DIR=.uv uv run pytest" }]);

  run(`cd "${COPY.directory}" && npm run screens`, { output: "Error: listen EPERM: operation not permitted 127.0.0.1" });
  run(`cd "${COPY.directory}" && npm run screens`, { sandboxed: false });
  expect(ways()).toContainEqual({ kind: "outside", command: "npm run screens" });

  for (const [kind, target, output] of [
    ["site", "registry.npmjs.org", "npm error code ENOTFOUND"],
    ["folder", "/data/prices", "cat: /data/prices/today: Permission denied"],
  ] as const) {
    const command = `node read.js ${kind}`;
    run(command, { output });
    solutions.opened("a", COPY.place, { kind, target });
    run(command);
    expect(ways()).toContainEqual({ kind, target, command });
  }
  // What was opened for another repository has nothing to do with it.
  run("node read.js again", { output: DENIED });
  solutions.opened("a", copyOf("other").place, { kind: "site", target: "example.com" });
  run("node read.js again");
  expect(describeSolutions(solutions.for(COPY.place)).join("\n").split("\n").toSorted()).toEqual([
    "- node read.js folder: the folder /data/prices (found by model-a). Get it with ask_for_access",
    "- node read.js site: the site registry.npmjs.org (found by model-a). Get it with ask_for_access",
    "- npm run screens: ran outside of it (found by model-a). Get it with ask_for_access",
    "- uv run pytest: UV_CACHE_DIR=.uv uv run pytest (found by model-a)",
    expect.stringMatching(/it can be a makeshift.*all that the usual command does.*a better way/),
  ]);
});

test("the same thing can be written in other ways", { tags: ["DEV-28"] }, () => {
  for (const [stopped, command] of [
    ["npm ci --cache /var/npm", "npm ci --cache .npm"],
    ["/opt/tools/uv sync", "mkdir -p .uv && UV_CACHE_DIR=.uv uv sync"],
    ["make test", "make TMPDIR=.tmp test"],
    ["pnpm test", "npx pnpm test"],
  ] as const) {
    const { after, ways } = learn();
    after(stopped, command, stopped);
    expect(ways()).toContainEqual({ kind: "instead", command: stopped, instead: command });
  }
  const { run, ways } = learn();
  run("just check", { output: "sh: just: not found", exitCode: 127 });
  run("npx just check");
  run("tox", { output: `FileNotFoundError: No such file or directory: '${homedir()}/.tox'` });
  run("tox --workdir .tox");
  run("npx shoot", { output: "Error: ENOENT: no such file or directory, mkdir '/var/lib/shots'" });
  run("SHOTS=.shots npx shoot");
  expect(ways()).toEqual(expect.arrayContaining([
    { kind: "instead", command: "just check", instead: "npx just check" },
    { kind: "instead", command: "tox", instead: "tox --workdir .tox" },
    { kind: "instead", command: "npx shoot", instead: "SHOTS=.shots npx shoot" },
  ]));
});

test("other commands can test a change, too", { tags: ["DEV-28"] }, () => {
  const { solutions, run, ways } = learn();
  for (const command of ["npm test", "npm install left-pad", "npm run lint"]) run(command, { output: DENIED });
  solutions.tested("a", "forge.invalid/acme/other", ["make"]);
  expect(ways()).toEqual([]);
  solutions.tested("a", COPY.place, ["sh tools/test.sh", "npm run lint"]);
  expect(ways()).toEqual([{ kind: "instead", command: "npm test", instead: "sh tools/test.sh && npm run lint" }]);
  // The next change has nothing to do with it.
  solutions.tested("a", COPY.place, ["make"]);
  expect(ways()).toHaveLength(1);
});

test("only what was stopped and then worked is kept", { tags: ["DEV-28"] }, () => {
  const { solutions, run, after, ways } = learn();
  // The same command worked later by itself, another one did something else, or it did nothing.
  after("npm test", "npm test");
  after("npm ci", "npm test");
  after("npm ci", "npm ci --dry-run");
  // This says nothing about the end of the first part.
  after("npm ci", "npm ci --cache .npm | tail");
  // The tests failed because of the code.
  run("npm run unit", { output: "AssertionError: expected 1 to be 2" });
  run("npm run unit -- src");
  run("npm run files", { output: `EACCES: permission denied, open '${join(COPY.directory, "data.txt")}'` });
  run("npm run files -- src");
  // Outside of the sandbox, it was something else that has stopped it.
  run("npm run push", { output: DENIED, sandboxed: false });
  run("npm run push -- origin");
  // Nobody may get to see this, and that is too long.
  after("npm run load", "API_TOKEN=a1b2c3d4e5f6 npm run load");
  after("npm run load", `npm run load -- ${"x".repeat(300)}`);
  // It isn't clear in which copy this was, and there it was another one.
  const copies = [COPY, copyOf("other")];
  run("npm run both", { output: DENIED, copies });
  run("npm run both -- src", { copies });
  run(`cd "${copies[1]!.directory}" && npm run one`, { output: DENIED, copies });
  run(`cd "${COPY.directory}" && npm run one -- src`, { copies });
  // A conversation that is gone has nothing left.
  run("npm run last", { output: DENIED });
  solutions.forgetChat("a");
  run("npm run last -- src");
  expect(ways()).toEqual([]);
  expect(describeSolutions([])).toEqual([]);
});

test("what helps is counted once for each conversation, and stays when the app closes", { tags: ["DEV-28", "DEV-29"] }, () => {
  const { solutions, read, run, after } = learn();
  after("npm ci", "npm ci --cache .npm");
  run("npm ci --cache .npm");
  const uses = () => read().all.map((one) => one.uses);
  expect(uses()).toEqual([1]);
  run("npm ci --cache .npm", { chat: "b" });
  after("npm ci", "npm ci --cache .npm", "c");
  expect(uses()).toEqual([3]);
  solutions.openedPrograms("a", COPY.place, ["npm"]);
  solutions.openedPrograms("b", COPY.place, ["npm"]);
  expect(read().programsFor(COPY.place)).toEqual(["npm"]);
  expect(read().programsFor("forge.invalid/acme/other")).toEqual([]);
  expect(uses().toSorted()).toEqual([2, 3]);
  // The app opens the folders of programs, so nobody has to hear about them.
  expect(describeSolutions(read().all).join("\n")).not.toContain("- npm:");

  for (const { id } of solutions.all) solutions.forget(id);
  expect(read().all).toEqual([]);
});

test("a better way takes the place of a makeshift", { tags: ["DEV-28"] }, () => {
  const { solutions, run, after, ways } = learn();
  const kept = () => solutions.for(COPY.place).map((one) => ("instead" in one ? `${one.model}: ${one.instead}` : one.kind));
  // Somebody has got only one of the tests to run, and somebody else all of them.
  after("npm test", "npm test -- src/one.test.ts", "small");
  expect(kept()).toEqual(["model-small: npm test -- src/one.test.ts"]);
  after("npm test", "npm test --cache .npm", "smart");
  expect(kept()).toEqual(["model-smart: npm test --cache .npm"]);
  // Nobody has to run into the obstacle again for that, if it is surely the same command.
  run('CACHE=".my cache" DEBUG= npm test', { chat: "third" });
  expect(kept()).toEqual(['model-third: CACHE=".my cache" DEBUG= npm test']);
  run("CACHE=.cache npm test -- src/one.test.ts", { chat: "fourth" });
  run("CACHE=.cache npm test", { chat: "fourth", output: "AssertionError: expected 1 to be 2" });
  expect(kept()).toHaveLength(1);
  expect(kept()[0]).toContain("model-third");
  // What needs nobody's permission is better than what does.
  run("npm run screens", { output: DENIED });
  run("npm run screens", { sandboxed: false });
  run("DISPLAY=:1 npm run screens", { chat: "b" });
  expect(ways()).toHaveLength(2);
  expect(ways()).toContainEqual({ kind: "instead", command: "npm run screens", instead: "DISPLAY=:1 npm run screens" });
  // Two commands can need the same folder.
  for (const command of ["node read.js", "node write.js"]) {
    run(command, { output: DENIED });
    solutions.opened("a", COPY.place, { kind: "folder", target: "/data/prices" });
    run(command);
  }
  expect(ways()).toHaveLength(4);
});

test("another way goes away when it isn't needed or doesn't help any more", { tags: ["DEV-28"] }, () => {
  const { solutions, run, after, ways } = learn();
  const instead = (command: string) => ({ kind: "instead", command, instead: `CACHE=.cache ${command}` });
  for (const command of ["npm test", "npm ci"]) after(command, `CACHE=.cache ${command}`);
  // The code can be the reason, too.
  run("CACHE=.cache npm test", { output: "AssertionError: expected 1 to be 2" });
  run("npm test", { output: "AssertionError: expected 1 to be 2" });
  run("npm ci", { sandboxed: false });
  run("npm ci", { copies: [copyOf("other")] });
  expect(ways()).toContainEqual(instead("npm test"));
  run("npm test", { chat: "b" });
  expect(ways()).not.toContainEqual(instead("npm test"));

  after("npm ci", "CACHE=.cache npm ci", "c");
  expect(ways()).toEqual([instead("npm ci")]);
  run("CACHE=.cache npm ci", { output: DENIED, chat: "d" });
  expect(ways()).toEqual([]);

  // One of several commands that did the work of another
  run("npm test", { output: DENIED, chat: "e" });
  solutions.tested("e", COPY.place, ["sh tools/unit-tests.sh", "sh tools/check-screens.sh", "node compare.mjs"]);
  // What verifies the change without being a test doesn't replace one.
  expect(ways()).toEqual([{ kind: "instead", command: "npm test", instead: "sh tools/unit-tests.sh && sh tools/check-screens.sh" }]);
  run("sh tools/check-screens.sh", { output: DENIED, chat: "f" });
  expect(ways()).toEqual([]);
});

test("what nobody needs any more goes away", { tags: ["DEV-28"] }, () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => void vi.useRealTimers());
  const allowed: string[] = [];
  const { solutions, run, after, ways } = learn((target) => allowed.includes(target));
  const later = (days: number) => vi.setSystemTime(Date.now() + days * 24 * 60 * 60 * 1000);
  solutions.openedPrograms("a", COPY.place, ["just"]);
  later(60);
  solutions.openedPrograms("b", COPY.place, ["npm"]);
  after("npm ci", "npm ci --cache .npm");
  later(20);
  // Using it doesn't keep it, so that somebody looks for a better way now and then.
  run("npm ci --cache .npm", { chat: "b" });
  run("npm run screens", { output: DENIED });
  run("npm run screens", { sandboxed: false });
  expect(ways()).toHaveLength(4);
  later(11);
  expect(ways()).toEqual([{ kind: "outside", command: "npm run screens" }, { kind: "program", program: "npm" }]);
  // Nobody has to ask for what the user has allowed for good.
  allowed.push("npm run screens");
  expect(ways()).toEqual([{ kind: "program", program: "npm" }]);

  for (let i = 0; i < 12; i++) {
    later(1);
    after(`make part${i}`, `make part${i} --quick`);
  }
  expect(solutions.all).toHaveLength(10);
  expect(ways()[0]).toMatchObject({ command: "make part11" });
});
