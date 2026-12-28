import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { Improvements } from "../server/improvements.ts";
import { home } from "./harness.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const copyOf = (name: string) => ({ name, place: `forge.invalid/acme/${name}`, directory: join("/work", "a", name) });
const COPY = copyOf("pricer");
const NO_SERVER = "Error: listen EPERM: operation not permitted 127.0.0.1:4173";

/** What tsukibito proposes after commands that ended like that */
function count(isAllowed = (_: string) => false) {
  const path = join(home, "improvements.json");
  const improvements = new Improvements(path, isAllowed);
  const run = (chat: string, output: string, { command = "npm test", copy = COPY, sandboxed = true } = {}) =>
    improvements.note(chat, { command, output, exitCode: output ? 1 : 0, sandboxed }, [copy]);
  return { improvements, run, list: () => new Improvements(path, isAllowed).list("dev") };
}

test("what is stopped in three requests is proposed once, without names", { tags: ["DEV-31"] }, () => {
  const { improvements, run, list } = count();
  run("a", `/home/kim/secret-plan/run.js\n${NO_SERVER}`);
  run("a", NO_SERVER);
  run("b", NO_SERVER, { command: "PORT=1 uv run pytest", copy: copyOf("rates") });
  expect(list()).toEqual([]);
  run("c", NO_SERVER, { command: "./start-secret-plan.sh" });
  const [found, ...others] = list();
  expect(others).toEqual([]);
  expect(found).toMatchObject({ wanted: "listen", codes: ["EPERM"], programs: ["npm", "uv"], requests: 3, repositories: 2, outside: false, expert: "dev" });
  expect(JSON.stringify(found)).not.toMatch(/secret-plan|pricer|rates|acme|kim/);
  // Nobody could do it.
  expect(improvements.list(undefined)).toEqual([]);
});

test("an answer holds until the same has come back as often, or for good", { tags: ["DEV-31"] }, () => {
  const { improvements, run, list } = count();
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => void vi.useRealTimers());
  const stop = (chats: string[]) => {
    for (const chat of chats) {
      vi.advanceTimersByTime(1000);
      run(chat, NO_SERVER);
    }
  };
  stop(["a", "b", "c"]);
  improvements.answer("listen", "later");
  expect(list()).toEqual([]);
  stop(["d", "e"]);
  expect(list()).toEqual([]);
  stop(["f"]);
  expect(list()).toMatchObject([{ id: "listen", requests: 3 }]);
  // After a week without it, nobody is asked.
  vi.advanceTimersByTime(8 * DAY_MS);
  expect(list()).toEqual([]);
  stop(["g", "h", "i"]);
  expect(list()).toHaveLength(1);
  improvements.answer("listen", "never");
  stop(["j", "k", "l"]);
  expect(list()).toEqual([]);
});

test("a command that has to run outside each time counts, unless the user allows it for good", { tags: ["DEV-31"] }, () => {
  let isAllowed = false;
  const { improvements, run, list } = count(() => isAllowed);
  // Copilot asks by itself to run it outside, and doesn't say why it was stopped.
  improvements.stopped("a", "npm run test:screen", [COPY]);
  for (const chat of ["a", "b", "c"]) run(chat, "", { command: "npm run test:screen", sandboxed: false });
  expect(list()).toMatchObject([{ id: "npm", wanted: null, codes: [], programs: ["npm"], requests: 3, outside: true }]);
  improvements.answer("npm", "later");
  isAllowed = true;
  for (const chat of ["d", "e", "f"]) run(chat, "", { command: "npm run test:screen", sandboxed: false });
  expect(list()).toEqual([]);
});

test("the app tells what a command wanted from what it says", { tags: ["DEV-31"] }, () => {
  const { improvements, run, list } = count();
  const wantedBy = (output: string, command = "npm test") => {
    for (const chat of ["a", "b", "c"]) run(`${chat} ${output}`, output, { command });
    const found = list();
    for (const { id } of found) improvements.answer(id, "later");
    return found.map(({ id, codes }) => [id, ...codes].join(" "));
  };
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => void vi.useRealTimers());
  const python = 'File "socketserver.py", line 478, in server_bind\n    self.socket.bind(self.server_address)\n    ~~~~^^^^\nPermissionError: [Errno 1] Operation not permitted';
  const cases: [string, string[]][] = [
    [python, ["listen EPERM"]],
    ["Error: connect EPERM 127.0.0.1:5432", ["connect EPERM"]],
    ["mkdir: cannot create directory '/home/kim/.cache': Read-only file system", ["write EROFS"]],
    ["Error: spawn EACCES", ["start EACCES"]],
    ["npm error code EPERM", ["npm EPERM"]],
    // Which folders and sites are open is up to the user.
    ["Error: EACCES: permission denied, open '/home/kim/data.csv'", []],
    ["Error: connect EPERM 192.0.2.1:443", []],
    ["getaddrinfo ENOTFOUND registry.example.com", []],
    // This is in the copy, and has nothing to do with the sandbox.
    [`${COPY.directory}/run.sh: Permission denied`, []],
    ["1 of 48 tests failed", []],
  ];
  for (const [output, wanted] of cases) {
    vi.advanceTimersByTime(1000);
    expect(wantedBy(output), output).toEqual(wanted);
  }
  vi.advanceTimersByTime(1000);
  expect(wantedBy("Operation not permitted", "./build.sh"), "a program that only the user knows").toEqual([]);
});
