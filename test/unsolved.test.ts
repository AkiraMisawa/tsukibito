import { join } from "node:path";
import { expect, test } from "vitest";
import { Unsolved } from "../server/stoppedCommands.ts";

const copyOf = (name: string) => ({ name, place: `forge.invalid/acme/${name}`, directory: join("/work", "a", name) });
const COPIES = ["pricer", "rates"].map(copyOf);
const DENIED = "Error: EPERM: operation not permitted, mkdir '/opt/shared'";

/** What is left after these commands. One with an output has failed, unless it hides that. */
function after(...commands: [command: string, output?: string][]): string[] {
  const unsolved = new Unsolved();
  for (const [text, output = ""] of commands) {
    const command = text.startsWith("cd") ? text : `cd "${COPIES[0]!.directory}" && ${text}`;
    unsolved.note("a", { command, output, exitCode: output && !text.includes("|") ? 1 : 0, sandboxed: true }, COPIES);
  }
  return unsolved.take("a");
}

test("a command stays unsolved until something else has done its work", { tags: ["DEV-30"] }, () => {
  const stopped = ["npm test", DENIED] as [string, string];
  expect(after(stopped)).toEqual(["npm test"]);
  expect(after(stopped, stopped)).toEqual(["npm test"]);
  // Looking for the reason, building and other repositories don't do it.
  const others = ["cat package.json | head -3", "git diff", "npm run build", `cd "${COPIES[1]!.directory}" && npm test`];
  expect(after(stopped, ...others.map((one) => [one] as [string]))).toEqual(["npm test"]);
  for (const way of ["npm test", "CACHE=.cache npm test", "node --test", "npm test | tail"]) expect(after(stopped, [way])).toEqual([]);

  expect(after(["just build", "sh: just: Permission denied"], ["ls -l tools && git status"])).toEqual(["just build"]);
  expect(after(["just build", "sh: just: Permission denied"], ["sh tools/build.sh"])).toEqual([]);
});

test("only what the sandbox may have stopped is unsolved", { tags: ["DEV-30"] }, () => {
  // Nobody can tell whether the sandbox was the reason if nothing says so.
  const header = "\n> pricer@1.0.0 test\n> node tools/run.js\n";
  expect(after(["npm test", header])).toEqual(["npm test"]);
  expect(after(["npm test", `${header}1 of 8 failed`], ["test -f a.txt", "\n"], ["git check-ignore dist", "\n"])).toEqual([]);
  // A pipe hides that it has failed.
  expect(after(["npm test 2>&1 | tail", DENIED])).toEqual(["npm test 2>&1 | tail"]);
  expect(after(["npm test", "AssertionError: expected 1 to be 2"], ["npm --version", DENIED])).toEqual([]);
  expect(after(["cd /elsewhere && npm test", DENIED])).toEqual([]);
});

test("nothing is left after the user has seen a change, or for the next message", { tags: ["DEV-30"] }, () => {
  const unsolved = new Unsolved();
  const stop = () => COPIES.forEach(({ directory }) => unsolved.stopped("a", `cd "${directory}" && npm test`, COPIES));
  stop();
  unsolved.settle("a", COPIES[1]!.place);
  expect(unsolved.take("b")).toEqual([]);
  expect(unsolved.take("a")).toEqual(["npm test"]);
  expect(unsolved.take("a")).toEqual([]);
});

test("what fails without a sandbox isn't its doing", { tags: ["DEV-22", "DEV-30"] }, () => {
  const unsolved = new Unsolved();
  for (const sandboxed of [false, true]) {
    unsolved.note("a", { command: `cd "${COPIES[0]!.directory}" && npm test`, output: DENIED, exitCode: 1, sandboxed }, COPIES);
    expect(unsolved.has("a")).toBe(sandboxed);
  }
});
