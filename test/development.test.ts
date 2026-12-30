import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { expect, onTestFinished, test, vi } from "vitest";
import { codeOf } from "../server/answers.ts";
import { hasSandbox } from "../server/claude/sandbox.ts";
import type { Conditions } from "../server/conditions.ts";
import { keepEvidence, lookAtConditions } from "../server/evidence.ts";
import { git } from "../server/git.ts";
import { addressesSchema } from "../server/repositoryAddress.ts";
import type { Approval, Decision, FileChange, Question } from "../shared/chat.ts";
import { standingOf } from "../shared/conditions.ts";
import type { Improvement } from "../shared/improvements.ts";
import type { Allowed, Target } from "../shared/permissions.ts";
import type { Solution } from "../shared/solutions.ts";
import { CLOCK_LAG_MS } from "./conditions.ts";
import { ANSWERS, copies, startFakeForge, type FakeForge } from "./fake-forge.ts";
import { addExpert, write } from "./folders.ts";
import { JAPANESE_TEXT, JAPANESE_TEXT_IN_SHIFT_JIS } from "./multilingual.ts";
import type { Call, FakeOptions } from "./fake-azure.ts";
import {
  app,
  azure,
  changeSetting,
  createChat,
  FIRST,
  get,
  home,
  host,
  ORIGIN,
  post,
  restartWith,
  SHELL_TOOL,
  watchUntil,
  WITH_CLAUDE,
} from "./harness.ts";
import { CORRECTED, obstacles } from "./obstacles.ts";
import { NAME_RIGHT, RIGHT, showRight, standingsOf, verifyChange } from "./published.ts";

type SandboxModule = { hasSandbox: (...args: never[]) => Promise<boolean> };

const sandboxes = vi.hoisted(() => {
  const state = { off: false };
  const withSwitch = async (original: () => Promise<SandboxModule>) => {
    const module = await original();
    const hasSandbox: SandboxModule["hasSandbox"] = async (...args) =>
      !state.off && module.hasSandbox(...args);
    return { ...module, hasSandbox };
  };
  return { state, withSwitch };
});
vi.mock("../server/claude/sandbox.ts", sandboxes.withSwitch);
vi.mock("../server/copilot/sandbox.ts", sandboxes.withSwitch);

/** Whether this computer can run commands in a sandbox */
const SANDBOX = await hasSandbox();

const OPEN: Call = { name: "open_repository", args: { repository: "pricer" } };
const propose = (more: object = {}): Call => ({
  name: "propose_change",
  args: {
    repository: "pricer",
    title: "Round prices",
    description: "Prices were not rounded",
    branch: "round-prices",
    ...ANSWERS,
    ...more,
  },
});

async function startExpert(forge: FakeForge, calls: FakeOptions["calls"] = []): Promise<string> {
  addExpert("dev", "Developer", `repositories: [${forge.address}]\n`);
  await restartWith({ words: ["ok"], calls });
  return createChat({ expert: "dev" });
}

/** Sends a message, answers every question, and returns the questions and the last state. */
async function talk(id: string, decision: Decision | ((question: Approval) => Decision) = "once", more: object = {}) {
  await post(`/api/chats/${id}/messages`, { text: "Go", model: FIRST, ...more });
  const questions: Approval[] = [];
  for (;;) {
    const state = await watchUntil(
      id,
      (s) =>
        s.approvals.some((one) => !questions.some(({ id }) => id === one.id)) ||
        (!s.running && s.messages.at(-1)?.role === "assistant"),
    );
    const question = state.approvals.find((one) => !questions.some(({ id }) => id === one.id));
    if (!question) return { questions, state };
    questions.push(question);
    const answer = typeof decision === "string" ? decision : decision(question);
    await post(`/api/chats/${id}/approvals/${question.id}`, { decision: answer });
  }
}

const takeBack = (target: Target) =>
  app.request(`${ORIGIN}/api/permissions`, {
    method: "DELETE",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify(target),
  });

const lastBody = () => JSON.stringify(azure.requests.at(-1)!.body);

/** A file in the copy of the first request */
const copy = (...path: string[]) => join(copies()[0]!, ...path);

test("an expert changes a copy of the latest commit", { tags: ["DEV-1", "DEV-3", "SAFE-7"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  expect(lastBody()).toContain("Read first, and keep to it: AGENTS.md");
  expect(readFileSync(copy("price.txt"), "utf8")).toBe("one\ntwo\nthree\n");

  await restartWith({
    words: ["ok"],
    calls: [
      { name: "view", args: { path: copy("price.txt") } },
      { name: "edit", args: { path: copy("price.txt"), old_str: "two", new_str: "2" } },
      { name: "create", args: { path: copy("new.txt"), file_text: "new\n" } },
      // Git would start a program that is named there.
      { name: "create", args: { path: copy(".git", "hooks", "pre-commit"), file_text: "x" } },
      { name: "create", args: { path: join(home, "outside.txt"), file_text: "x" } },
    ],
  });
  expect((await talk(id)).questions).toEqual([]);
  expect(readFileSync(copy("price.txt"), "utf8")).toBe("one\n2\nthree\n");
  // On Windows, Copilot ends lines like Windows does.
  expect(readFileSync(copy("new.txt"), "utf8").trimEnd()).toBe("new");
  expect(existsSync(copy(".git", "hooks", "pre-commit"))).toBe(false);
  expect(existsSync(join(home, "outside.txt"))).toBe(false);

  await forge.commit({ "price.txt": "one\ntwo\nthree\nfour\n" });
  const first = copy("price.txt");
  await restartWith({ words: ["ok"], calls: [OPEN] });
  const other = await createChat({ expert: "dev" });
  await talk(other);
  expect(lastBody()).toContain("Branch: main");
  expect(readFileSync(join(copies()[1]!, "price.txt"), "utf8")).toBe("one\ntwo\nthree\nfour\n");
  expect(readFileSync(first, "utf8")).toBe("one\n2\nthree\n");
});

test("a repository is downloaded once the user allows its address", { tags: ["DEV-2"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN, OPEN, OPEN]);
  const answers: Decision[] = ["deny", "once"];
  const { questions } = await talk(id, () => answers.shift()!);
  expect(questions).toMatchObject([
    { kind: "repository", address: forge.address },
    { kind: "repository", address: forge.address },
  ]);
  expect(existsSync(copy("price.txt"))).toBe(true);
});

test("an address with a password is refused", { tags: ["DEV-2", "EXPERT-2"] }, () => {
  const check = (...addresses: string[]) => addressesSchema.safeParse(addresses).success;
  expect(check("https://github.com/acme/pricer", "git@github.com:acme/other.git")).toBe(true);
  expect(check("https://me:secret@github.com/acme/pricer.git")).toBe(false);
  expect(check("https://secret@github.com/acme/pricer.git")).toBe(false);
  expect(check("ext::sh -c x")).toBe(false);
  expect(check("https://github.com/acme/pricer", "https://github.com/other/Pricer.git")).toBe(false);
});

test("an address cannot start a program", { tags: ["DEV-2", "DEV-10"] }, async () => {
  const forge = await startFakeForge();
  const made = join(home, "made-by-address").replaceAll("\\", "/");
  await startExpert({ ...forge, address: `"ext::sh -c touch% ${made} /pricer"` }, [OPEN]);
  const id = await createChat({ expert: "dev" });
  await talk(id);
  expect(lastBody()).toContain("not allowed");
  expect(existsSync(made)).toBe(false);
});

test("the settings can name the Git for repositories", { tags: ["SHARE-6"] }, async () => {
  const forge = await startFakeForge();
  await startExpert(forge, [OPEN]);
  await changeSetting("gitPath", join(home, "no-git"));
  await talk(await createChat({ expert: "dev" }));
  expect(lastBody()).toMatch(/Failed: .*no-git/);
});

test("a change becomes a pull request once the user allows it", { tags: ["DEV-7", "DEV-8"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  writeFileSync(copy("price.txt"), "one\n2\nthree\n");
  writeFileSync(copy("new.txt"), "new\n");

  await restartWith({ words: ["ok"], calls: [propose()] });
  const refused = await talk(id, "deny");
  expect(refused.questions).toMatchObject([
    {
      kind: "change",
      repository: "pricer",
      title: "Round prices",
      base: "main",
      again: false,
      files: [
        { path: "new.txt", added: 1, removed: 0, content: "new file mode 100644\n@@ -0,0 +1 @@\n+new" },
        { path: "price.txt", added: 1, removed: 1, content: "@@ -1,3 +1,3 @@\n one\n-two\n+2\n three" },
      ],
    },
  ]);
  expect(await forge.branches()).toEqual(["main"]);
  expect(lastBody()).toContain("The user declined");

  await restartWith({ words: ["ok"], calls: [propose()] });
  const { state } = await talk(id);
  const published = forge.pullRequests[0]!;
  expect(published).toMatchObject({ title: "Round prices", body: "Prices were not rounded", base: "main" });
  expect(published.head).toMatch(/^tsukibito\/round-prices-/);
  expect(await forge.branches()).toEqual(["main", published.head]);
  expect(await forge.read(published.head, "price.txt")).toBe("one\n2\nthree\n");
  expect(await forge.read("main", "price.txt")).toBe("one\ntwo\nthree\n");
  const change = { repository: "pricer", branch: published.head, url: published.html_url, opened: true };
  expect(state.messages).toContainEqual(
    expect.objectContaining({ role: "change", text: "Round prices", change }),
  );

  // The next change is compared with what is already there.
  writeFileSync(copy("price.txt"), "one\n2\n3\n");
  const again = propose({ title: "Round more", branch: "other-words" });
  await restartWith({ words: ["ok"], calls: [again, again] });
  const more = await talk(id);
  expect(more.questions).toMatchObject([
    { title: "Round more", branch: published.head, again: true, files: [{ path: "price.txt" }] },
  ]);
  expect(lastBody()).toContain("Nothing has changed");
  expect(more.state.messages).toContainEqual(
    expect.objectContaining({ role: "change", text: "Round more", change }),
  );
  expect(forge.pullRequests).toHaveLength(1);
  expect(await forge.read(published.head, "price.txt")).toBe("one\n2\n3\n");
});

test("the description of a pull request lists what was verified", { tags: ["DEV-46", "SAFE-14"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  const drop = async (what: string) => {
    const { conditions } = await host.agent;
    conditions.drop(id, conditions.find(id, what).id);
  };
  const wanted = ["The page shows the prices", "It doesn't get slower"];
  (await host.agent).conditions.name(id, wanted.map((what) => ({ what, how: "a look", from: { user: true } })));
  await drop("It doesn't get slower");
  const { questions } = await publish(id, copy("price.txt"), { answer: "once" });
  const list = `- [ ] The page shows the prices\n- [x] ${RIGHT}: 2 passed\n- ~~It doesn't get slower~~`;
  expect(questions).toMatchObject([{ kind: "change", listed: list }]);
  const [published] = forge.pullRequests;
  const [before, after] = published!.body.split(list);
  expect(before).toBe("Prices were not rounded\n\n<!-- tsukibito: conditions -->\n");

  // Somebody has written something above and below since.
  published!.body = `Please look at this first\n\n${published!.body}\n\nSee also #12`;
  await drop("The page shows the prices");
  await publish(id, copy("price.txt"), { answer: "once" });
  const now = `- [x] ${RIGHT}: 2 passed\n- ~~The page shows the prices~~\n- ~~It doesn't get slower~~`;
  expect(published!.body).toBe(`Please look at this first\n\n${before}${now}${after}\n\nSee also #12`);

  // The change is published all the same if the description stays as it is.
  forge.opinions.forbids = "Not yours";
  await publish(id, copy("price.txt"), { answer: "once" });
  expect(lastBody()).toMatch(/Published\. Pull request: \S+\. Its description still has the conditions of the last change: .*Not yours/);

  // What the expert writes there leaves the computer like the rest of the description.
  const lines = [RIGHT, ...wanted].map((condition) => ({ condition, line: `ghp_${"aZ3kQ9xW".repeat(5)}` }));
  expect((await publish(id, copy("price.txt"), { call: propose({ in_its_language: lines }) })).questions).toEqual([]);
  expect(lastBody()).toContain("The app has not done this");
});

const placeIn = ({ address }: FakeForge) => `${new URL(address).host}/acme/pricer`;
const allowPlace = (forge: FakeForge) => post("/api/permissions", [{ kind: "repository", target: placeIn(forge) }]);

type Publishing = { call?: Call; answer?: Decision; isVerified?: boolean };

/** Changes a file and has the expert propose that. */
async function publish(id: string, file: string, { call = propose(), answer = "deny", isVerified = true }: Publishing = {}) {
  writeFileSync(file, `${randomUUID()}\n`);
  await restartWith({ words: ["ok"], calls: [call] });
  if (isVerified) await verifyChange(id, dirname(file));
  const { questions, state } = await talk(id, answer);
  return { questions, change: state.messages.findLast(({ role }) => role === "change")?.change };
}

test("changes to a repository go out without a question if the user allows that for good", { tags: ["DEV-7", "DEV-17", "SAFE-16"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  const first = await publish(id, copy("price.txt"), { answer: "always" });
  expect(first.questions).toMatchObject([{ kind: "change", repository: "pricer", place: placeIn(forge) }]);
  // The user has seen it.
  expect(first.change).toMatchObject({ opened: true });
  expect(first.change).not.toHaveProperty("unasked");
  expect(await get<Allowed[]>("/api/permissions")).toMatchObject([{ kind: "repository", target: placeIn(forge), uses: 1 }]);

  const second = await publish(id, copy("price.txt"));
  expect(second.questions).toEqual([]);
  expect(lastBody()).toContain("The user wasn't asked");
  const checks = expect.arrayContaining([expect.objectContaining({ verdict: "broken" })]);
  const verification = { needed: true, conditions: [{ what: RIGHT, evidence: [{ holds: true, said: "2 passed" }] }], dropped: [], seconds: 2 };
  const unasked = { structure: ANSWERS.structure, checks, verification, conflicts: [] };
  expect(second.change).toMatchObject({ opened: true, unasked });
  expect(forge.pullRequests).toHaveLength(1);
});

test("the user is asked about a change that isn't verified, whatever they have allowed", { tags: ["DEV-17", "DEV-26"] }, async () => {
  const forge = await startFakeForge();
  await allowPlace(forge);
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  // That can't be allowed for good, so the next one is asked about, too.
  for (const answer of ["always", "once"] as const) {
    const { questions, change } = await publish(id, copy("price.txt"), { answer, isVerified: false });
    expect(questions.map(standingsOf)).toEqual([[]]);
    expect(change).not.toHaveProperty("unasked");
  }
  expect(await get<Allowed[]>("/api/permissions")).toMatchObject([{ kind: "repository", uses: 0 }]);
  expect((await publish(id, copy("price.txt"))).questions).toEqual([]);
});

test("that holds in every conversation, and for no other repository", { tags: ["DEV-17"] }, async () => {
  const forge = await startFakeForge();
  await allowPlace(forge);
  const other = join(home, "tools.git");
  await git(["clone", "--quiet", "--bare", forge.address, other]);
  addExpert("dev", "Developer", `repositories: [${forge.address}, ${other}]\n`);
  await restartWith({ words: ["ok"], calls: [OPEN, { name: "open_repository", args: { repository: "tools" } }] });
  const id = await createChat({ expert: "dev" });
  await talk(id);
  expect((await publish(id, copy("price.txt"))).questions).toEqual([]);
  expect(forge.pullRequests).toHaveLength(1);
  const elsewhere = await publish(id, copy("..", "tools", "price.txt"), { call: propose({ repository: "tools" }) });
  expect(elsewhere.questions).toMatchObject([{ kind: "change", repository: "tools" }]);
});

test("what is secret or has no answer to the standards stays here all the same", { tags: ["DEV-13", "DEV-17", "SAFE-14", "SAFE-17"] }, async () => {
  const forge = await startFakeForge();
  await allowPlace(forge);
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  await publish(id, copy("price.txt"), { call: propose({ structure: undefined }) });
  expect(lastBody()).toContain("Nothing was taken");
  await publish(id, copy("server.key"));
  expect(lastBody()).toContain("The app has not done this");
  rmSync(copy("server.key"));
  await takeBack({ kind: "repository", target: placeIn(forge) });
  expect((await publish(id, copy("price.txt"))).questions).toHaveLength(1);
  expect(forge.pullRequests).toEqual([]);
});

test("every address of a repository is the same for a permission", { tags: ["DEV-17"] }, async () => {
  await post("/api/permissions", [{ kind: "repository", target: "git.example.com/acme/pricer" }]);
  const agent = await host.agent;
  const same = ["https://git.example.com/acme/pricer.git", "git@git.example.com:Acme/Pricer.git", "ssh://git@git.example.com:22/acme/pricer/"];
  expect(same.map((address) => agent.mayPublish(address))).toEqual([true, true, true]);
  const others = ["https://git.example.com/acme/pricer-2", "https://example.com/acme/pricer", "https://git.example.com:8443/acme/pricer", "/srv/git.example.com/acme/pricer"];
  expect(others.map((address) => agent.mayPublish(address))).toEqual([false, false, false, false]);
});

test("a change that isn't verified goes back to the expert once", { tags: ["DEV-26", "DEV-27"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  writeFileSync(copy("price.txt"), "2\n");
  await restartWith({ words: ["ok"], calls: [propose(), NAME_RIGHT, propose()], insists: false });
  const { questions } = await talk(id);
  // The first time, only the expert has heard of it.
  expect(outputs().at(-3)).toContain("The user hasn't seen this yet, because it isn't verified. You have named no conditions.");
  expect(questions).toMatchObject([{ kind: "change", verification: { needed: true, conditions: [{ what: RIGHT }], dropped: [] } }]);
  expect(questions.map(standingsOf)).toEqual([["open"]]);
  expect(forge.pullRequests).toHaveLength(1);

  // Once the user has dropped the only one, the expert has nothing left to verify.
  const { conditions } = await host.agent;
  conditions.drop(id, conditions.find(id, RIGHT).id);
  writeFileSync(copy("price.txt"), "3\n");
  await restartWith({ words: ["ok"], calls: [propose({ not_verified: "The batch of the night" })], insists: false });
  const without = { needed: true, conditions: [], dropped: [RIGHT], left: "The batch of the night" };
  expect((await talk(id)).questions).toMatchObject([{ kind: "change", verification: without }]);
});

test("a change to nothing but texts goes to the user without conditions", { tags: ["DEV-26"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  writeFileSync(copy("AGENTS.md"), "Keep it shorter\n");
  await restartWith({ words: ["ok"], calls: [propose()], insists: false });
  expect((await talk(id)).questions).toMatchObject([{ kind: "change", verification: { needed: false, conditions: [] } }]);
  // So nobody is told that it wasn't verified.
  expect(existsSync(join(home, "checkups.json"))).toBe(false);
});

test("the user sees how the conditions stand at that moment, and how long that took", { tags: ["DEV-27"] }, async () => {
  const id = await startExpert(await startFakeForge(), [OPEN]);
  await talk(id);
  const agent = await host.agent;
  const look = () => lookAtConditions(agent, id, ["price.txt"]);
  const run = (command: string, seconds?: number) => agent.testRuns.note(id, { command: `cd "${copy(".")}" && ${command}`, exitCode: 0, seconds, output: "2 passed" });
  const show = async (what: string, ...commands: string[]) => {
    agent.conditions.name(id, [{ what, how: "a look", from: { user: true } }]);
    const evidence = await keepEvidence(agent, id, { holds: true, said: "Right", commands, pictures: [] });
    agent.conditions.addEvidence(id, agent.conditions.find(id, what).id, evidence);
  };
  run("npm test", 2);
  run("npm run compare", 3);
  await show("The prices are right", "npm test");
  // One run can show two things. It took its time only once.
  await show("The others stay", "npm test", "npm run compare");
  expect(await look()).toMatchObject({ seconds: 5 });

  // Nobody has told the app about this change.
  writeFileSync(copy("price.txt"), "2\n");
  const later = await look();
  expect(later.conditions.map(standingOf)).toEqual(["outdated", "outdated"]);
  expect(later).not.toHaveProperty("seconds");
  await sleep(CLOCK_LAG_MS);
  run("npm test", 2);
  run("npm run look");
  await show("The prices are right", "npm test");
  await show("The page shows them", "npm run look");
  expect(await look()).not.toHaveProperty("seconds");
});

test("a change that is verified in part teaches nothing about how to verify", { tags: ["DEV-28", "DEV-35"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  const stopped = { command: `cd "${copy(".")}" && npm run check`, exitCode: 1, output: "Error: EPERM: operation not permitted", sandboxed: true };
  const what = "The page shows the prices";
  /** Proposes a change after another command than the usual one has verified it, and returns what the app keeps of that */
  async function change(price: string, about: (conditions: Conditions) => void) {
    writeFileSync(copy("price.txt"), price);
    await restartWith({ words: ["ok"], calls: [propose()] });
    const { conditions, solutions } = await host.agent;
    solutions.note(id, stopped, [{ name: "pricer", place: placeIn(forge), directory: copy(".") }]);
    about(conditions);
    await verifyChange(id);
    await talk(id, "deny");
    return { seen: JSON.parse(readFileSync(join(home, "checkups.json"), "utf8")).seen, solutions: solutions.all };
  }
  const partly = await change("2\n", (conditions) => conditions.name(id, [{ what, how: "a look", from: { user: true } }]));
  expect(partly).toMatchObject({ seen: [{ standing: "partly" }], solutions: [] });
  const whole = await change("3\n", (conditions) => conditions.drop(id, conditions.find(id, what).id));
  const instead = { kind: "instead", command: "npm run check", instead: "npm test" };
  expect(whole).toMatchObject({ seen: [{ standing: "passed" }], solutions: [instead] });
});

test.runIf(SANDBOX)("an expert verifies its change before the user sees it", { tags: ["DEV-26", "DEV-27"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  writeFileSync(copy("price.txt"), "2\n");
  const tests = ["grep -q 2 price.txt", "grep -q 3 price.txt"];
  const run = (text: string) => command(`cd "${copy(".")}" && ${text}`);
  const calls = [NAME_RIGHT, run(tests[0]!), showRight(tests[0]!), run("echo 3 >> price.txt"), propose(), ...tests.map(run), showRight(...tests), propose()];
  await restartWith({ words: ["ok"], calls, insists: false });
  const { questions } = await talk(id, "deny");
  expect(outputs().at(-5)).toContain(`Still to verify:\n- ${RIGHT} (the tests): verify it again, because the files have changed since`);
  expect(questions.map(standingsOf)).toEqual([["verified"]]);
  expect(questions).toMatchObject([{ verification: { seconds: expect.any(Number) } }]);
});

test.runIf(SANDBOX)("the app knows what it took to verify a change, and what ended in two ways", { tags: ["DEV-35"] }, async () => {
  addProgram("greet", LEADS["a script"]);
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  writeFileSync(copy("price.txt"), "1\n");
  // The app opens the program for the second time, so that says nothing about the tests.
  const greet = command(`cd "${copy(".")}" && greet`);
  await restartWith({ words: ["ok"], calls: [NAME_RIGHT, greet, greet, showRight("greet"), propose()] });
  const { questions } = await talk(id, "deny");
  expect(standingsOf(questions.at(-1))).toEqual(["verified"]);
  const { seen } = JSON.parse(readFileSync(join(home, "checkups.json"), "utf8"));
  expect(seen).toMatchObject([{ name: "pricer", chat: id, expert: "dev", standing: "passed", seconds: expect.any(Number), unsteady: [] }]);
});

test("a change needs an answer to every standard before the user sees it", { tags: ["DEV-13"] }, async () => {
  const forge = await startFakeForge({
    files: { "price.txt": "one\n", "REVIEW.md": "Be kind\n", "ARCHITECTURE.md": "One file per price\n", "ruff.toml": "" },
  });
  write("standards/digits.md", "---\nname: Digits\n---\n\n- Prices have two digits.\n");
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  for (const text of ["keep to it: REVIEW.md", "Design and guidelines: ARCHITECTURE.md", "propose_change: ruff.toml", "## Digits (id: digits)"]) {
    expect(lastBody(), text).toContain(text);
  }
  writeFileSync(copy("price.txt"), "1.00\n");
  const line = codeOf({ id: "digits", item: "Prices have two digits." });
  const answer = { line, verdict: "kept", reason: "It is 1.00." };
  const standards = [...ANSWERS.standards, answer];
  await restartWith({ words: ["ok"], calls: [propose({ structure: undefined }), propose({ standards })] });
  const { questions } = await talk(id);
  expect(lastBody()).toContain("Nothing was taken. Answer these, too:");
  expect(questions).toHaveLength(1);
  const [question] = questions as Extract<Question, { kind: "change" }>[];
  expect(question!.structure).toBe(ANSWERS.structure);
  expect(question!.checks).toHaveLength(standards.length);
  expect(question!.checks.at(-1)).toMatchObject({ standard: "Digits", verdict: "kept", reason: "It is 1.00." });
  // Others don't get to see it.
  expect(forge.pullRequests).toMatchObject([{ body: "Prices were not rounded" }]);
});

test("without a pull request, the user learns where to open one", { tags: ["DEV-7"] }, async () => {
  const forge = await startFakeForge({ refuses: "Only from forks" });
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  writeFileSync(copy("price.txt"), "1\n");
  await restartWith({ words: ["ok"], calls: [propose()] });
  const { state } = await talk(id);
  expect(lastBody()).toContain("Only from forks");
  const change = { url: "https://forge.invalid/new", opened: false };
  expect(state.messages).toContainEqual(
    expect.objectContaining({ role: "change", change: expect.objectContaining(change) }),
  );
});

test("the copies are deleted with the conversation", { tags: ["DEV-9"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  const folder = dirname(copies()[0]!);
  expect(existsSync(folder)).toBe(true);
  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE" });
  expect(existsSync(folder)).toBe(false);
  const [store] = readdirSync(join(home, "repositories"));
  const refs = await git(["for-each-ref", "refs/tsukibito"], { directory: join(home, "repositories", store!) });
  expect(refs.stdout.toString()).toBe("");
});

/** Commands that work in every shell */
const command = (text: string, more: object = {}): Call => ({
  name: SHELL_TOOL,
  args: { command: text, description: "Test", ...more },
});

async function runInCopy(
  texts: string[],
  answer: Decision | ((question: Approval) => Decision),
  settings?: object,
) {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  await restartWith({
    words: ["ok"],
    calls: texts.map((text) => command(`cd "${copy()}"; ${text}`)),
  }, settings);
  return { id, ...(await talk(id, answer)) };
}

/** A place that is neither temporary nor in the home folder of the app */
function outsideFile(): string {
  const path = join(import.meta.dirname, "..", "node_modules", `made-by-test-${randomUUID()}`);
  onTestFinished(() => rmSync(path, { force: true }));
  return path;
}

/** What the model got from the last commands */
const outputs = () => {
  const input = azure.requests.at(-1)!.body.input as { type?: string; output?: unknown }[];
  return input.filter(({ type }) => type === "function_call_output").map(({ output }) => String(output));
};

test.runIf(SANDBOX)("commands run in a sandbox without asking", { tags: ["DEV-3"] }, async () => {
  const outside = outsideFile();
  const knowledge = join(home, "experts", "dev", "knowledge", "facts.md");
  const { questions } = await runInCopy(
    [
      "echo made > made.txt; git log --format=%s",
      `echo x > "${outside}"`,
      `echo x >> "${knowledge}"`,
    ],
    "deny",
  );
  expect(outputs().at(-3)).toContain("Change");
  expect(readFileSync(copy("made.txt"), "utf8")).toBe("made\n");
  expect(existsSync(outside)).toBe(false);
  expect(readFileSync(knowledge, "utf8")).toBe("Body of the facts about dev\n");
  // Copilot asks to run what failed once more, without the sandbox.
  const asked = questions.map((question) => question.kind === "command" && question.command);
  expect(asked.filter((text) => !String(text).includes("echo x"))).toEqual([]);
});

test.runIf(SANDBOX)("commands tell what an expert has changed from what it has taken in", { tags: ["DEV-18"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  writeFileSync(copy("price.txt"), "1\n");
  await forge.commit({ "other.txt": "new\n" });
  const main = (await forge.git("rev-parse", "main")).stdout.toString().trim();
  await restartWith({
    words: ["ok"],
    calls: [
      { name: "update_copy", args: { repository: "pricer" } },
      command(`cd "${copy()}"; git reset -q ${main}; git diff --name-only; git status --porcelain`),
    ],
  });
  expect((await talk(id, "deny")).questions).toEqual([]);
  expect(outputs().at(-2)).toContain(`git reset -q ${main}`);
  expect(outputs().at(-1)).toContain("price.txt");
  expect(outputs().at(-1)).not.toContain("other.txt");
});

test.runIf(SANDBOX)("commands in the sandbox see no secrets", { tags: ["DEV-4"] }, async () => {
  vi.stubEnv("TEST_API_TOKEN", "TOP SECRET");
  write("notes.txt", "TOP SECRET");
  write("work/other/pricer/notes.txt", "TOP SECRET");
  const folder = mkdtempSync(join(homedir(), ".tsukibito-test-"));
  onTestFinished(() => rmSync(folder, { recursive: true }));
  writeFileSync(join(folder, "notes.txt"), "TOP SECRET");
  const files = [home, join(home, "work", "other", "pricer"), folder].map((place) => join(place, "notes.txt"));
  await runInCopy(["echo $TEST_API_TOKEN; cat price.txt", ...files.map((file) => `cat "${file}"`)], "deny");
  expect(outputs().at(-4)).toContain("two");
  expect(outputs()).toHaveLength(5);
  expect(lastBody()).not.toContain("TOP SECRET");
});

test.runIf(SANDBOX)("commands read what is attached, but can't change it", { tags: ["FILE-6", "DEV-4"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  // The checksum of the content names the folder.
  const place = join(home, "attachments", createHash("sha256").update("96 boxes").digest("hex").slice(0, 32), "file.txt");
  const calls = [command(`cp "${place}" "${copy("count.txt")}"`), command(`echo x >> "${place}"`)];
  await restartWith({ words: ["ok"], calls });
  await talk(id, "deny", { files: [{ name: "count.txt", data: Buffer.from("96 boxes").toString("base64") }] });
  expect(readFileSync(copy("count.txt"), "utf8")).toBe("96 boxes");
  expect(readFileSync(place, "utf8")).toBe("96 boxes");
});

test.runIf(SANDBOX)("commands find programs behind links in the home folder", { tags: ["DEV-3"] }, async () => {
  const tools = mkdtempSync(join(tmpdir(), "tsukibito-tools-"));
  const own = mkdtempSync(join(homedir(), ".tsukibito-test-"));
  onTestFinished(() => [tools, own].forEach((folder) => rmSync(folder, { recursive: true })));
  writeFileSync(join(tools, "greet"), "#!/bin/sh\necho hello\n", { mode: 0o755 });
  // As Nix does it
  symlinkSync(tools, join(own, "first"));
  symlinkSync(join(own, "first"), join(own, "profile"));
  vi.stubEnv("PATH", `${join(own, "profile")}${delimiter}${process.env.PATH}`);
  await runInCopy(["greet"], "deny");
  expect(outputs().at(-1)).toContain("hello");
});

test.runIf(SANDBOX).for([
  ["all", { homeFolder: "all" }],
  ["a folder", { open: ["DATA"] }],
] as const)("the user opens %s for commands", { tags: ["DEV-21", "DEV-4"] }, async ([, choice]) => {
  // Other tests add folders to the real one and remove them, so that they could be gone when a command starts.
  const user = mkdtempSync(join(homedir(), ".tsukibito-test-"));
  onTestFinished(() => rmSync(user, { recursive: true }));
  for (const name of ["HOME", "USERPROFILE"]) vi.stubEnv(name, user);
  const data = join(user, "data");
  mkdirSync(join(data, "private"), { recursive: true });
  writeFileSync(join(data, "notes.txt"), "for everyone");
  writeFileSync(join(data, "private", "notes.txt"), "TOP SECRET");
  write("notes.txt", "TOP SECRET");
  const own = dirname(write("experts/dev/private/notes.txt", "TOP SECRET"));
  const settings = { ...choice, ...("open" in choice && { open: [data] }), closed: [join(data, "private"), own] };
  const places = [data, join(data, "private"), own, home];
  const { questions } = await runInCopy(
    ["cat price.txt", ...places.map((place) => `cat "${place}/notes.txt"`)],
    "deny",
    { sandbox: settings },
  );
  expect(outputs().at(-5)).toContain("two");
  expect(outputs().at(-4)).toContain("for everyone");
  expect(lastBody()).not.toContain("TOP SECRET");
  // Copilot asks to run what it can't read outside of the sandbox.
  expect(questions.filter((one) => one.kind !== "command" || one.command.includes(`"${data}/notes`))).toEqual([]);

  // With its other tools, the expert sees the same.
  await restartWith({ words: ["ok"], calls: places.map((place) => ({ name: "view", args: { path: join(place, "notes.txt") } })) }, { sandbox: settings });
  await talk(await createChat({ expert: "dev" }), "deny");
  expect(outputs()[0]).toContain("for everyone");
  for (const output of outputs().slice(1, 3)) expect(output).toContain("The user has closed it");
  expect(lastBody()).not.toContain("TOP SECRET");
});

/**
 * Adds a program to the PATH that only leads to its parts, which are in another folder of the home
 * folder, as that of an agent or of a version manager. Returns that folder.
 */
function addProgram(name: string, lead: (cli: string, bin: string) => void): string {
  const own = mkdtempSync(join(homedir(), ".tsukibito-test-"));
  onTestFinished(() => rmSync(own, { recursive: true }));
  const put = (path: string, text: string, mode = 0o755) => {
    mkdirSync(dirname(join(own, path)), { recursive: true });
    writeFileSync(join(own, path), text, { mode });
    return join(own, path);
  };
  const cli = put(`node/lib/node_modules/${name}/bin/cli.cjs`, "#!/usr/bin/env node\nrequire('../lib/main.cjs');\n");
  put(`node/lib/node_modules/${name}/lib/main.cjs`, `console.log("This is ${name}");\n`);
  put("settings.json", "TOP SECRET", 0o644);
  put("other/lib/notes.txt", "TOP SECRET", 0o644);
  mkdirSync(join(own, "bin"));
  lead(cli, join(own, "bin", name));
  vi.stubEnv("PATH", `${join(own, "bin")}${delimiter}${process.env.PATH}`);
  return own;
}

const LEADS = {
  "a link": (cli: string, bin: string) => symlinkSync(cli, bin),
  "a script": (cli: string, bin: string) =>
    writeFileSync(bin, `#!/bin/sh\nexec node "${cli}" "$@"\n`, { mode: 0o755 }),
};

test.runIf(SANDBOX).for(Object.entries(LEADS))(
  "what a repository needs starts at once behind %s",
  { tags: ["DEV-19", "DEV-25"] },
  async ([, lead]) => {
    const own = addProgram("npm", lead);
    const forge = await startFakeForge({ files: { "package.json": "{}" } });
    const id = await startExpert(forge, [OPEN]);
    await talk(id);
    expect(lastBody()).not.toContain("didn't start");
    // The user sees which folder was opened, without a question.
    const { messages } = await watchUntil(id, ({ running }) => !running);
    const opened = messages.flatMap(({ access }) => access ?? []);
    expect(opened).toMatchObject([{ kind: "programs", target: expect.stringContaining(own) }]);
    expect(opened[0]).not.toHaveProperty("by");
    await restartWith({ words: ["ok"], calls: [OPEN, command("npm test"), command(`cat "${own}/settings.json"`)] });
    await talk(id, "deny");
    expect(outputs().at(-2)).toContain("This is npm");
    expect(lastBody()).not.toContain("TOP SECRET");
  },
);

test.runIf(SANDBOX)("a program starts at once although the one that it starts is hidden, too", { tags: ["DEV-19", "DEV-20"] }, async () => {
  const helper = addProgram("salute", LEADS["a link"]);
  addProgram("npm", (_, bin) => writeFileSync(bin, "#!/bin/sh\nexec salute\n", { mode: 0o755 }));
  const forge = await startFakeForge({ files: { "package.json": "{}" } });
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  expect(lastBody()).not.toContain("didn't start");
  await restartWith({ words: ["ok"], calls: [OPEN, command("npm test"), command(`cat "${helper}/settings.json"`)] });
  await talk(id, "deny");
  expect(outputs().at(-2)).toContain("This is salute");
  expect(lastBody()).not.toContain("TOP SECRET");
});

test.runIf(SANDBOX)("programs start at once in a request that goes on after the app was closed", { tags: ["DEV-19"] }, async () => {
  addProgram("npm", LEADS["a link"]);
  const forge = await startFakeForge({ files: { "package.json": "{}" } });
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  await restartWith({ words: ["ok"], calls: [command(`cd "${copy()}" && npm test`)] });
  await talk(id, "deny");
  expect(outputs().at(-1)).toContain("This is npm");
  expect(outputs().at(-1)).not.toContain("The sandbox hid");
});

test.runIf(SANDBOX).for(Object.entries(LEADS))(
  "a command runs again once the app has opened what it needs behind %s",
  { tags: ["DEV-20"] },
  async ([, lead]) => {
    const own = addProgram("greet", lead);
    const { questions } = await runInCopy(["greet | cat", "greet", `cat "${own}/settings.json"`], "deny");
    const [first, second] = outputs().slice(-3);
    const all = lastBody();
    // Where Node.js is in the home folder, too, that was opened as well.
    const [, hidden] = /The sandbox hid (.*?) from this command/.exec(all) ?? [];
    expect(hidden).toContain(join(own, "node", "lib", "node_modules", "greet"));
    expect(first).not.toContain("This is greet");
    expect(second).toContain("This is greet");
    expect(all).not.toContain("TOP SECRET");
    // Copilot asks about the settings.
    expect(questions.filter((question) => question.kind !== "command" || !question.command.includes("settings"))).toEqual([]);
  },
);

// Copilot asks to run a command outside at once where it recognizes the sandbox, such as on a Mac.
test.runIf(SANDBOX && !WITH_CLAUDE)("the app opens a program before anybody is asked to run it outside", { tags: ["DEV-20"] }, async () => {
  addProgram("greet", LEADS["a link"]);
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  const text = `cd "${copy()}" && greet`;
  await restartWith({ words: ["ok"], calls: [command(text, { dangerouslyDisableSandbox: true }), command(text)] });
  const { questions } = await talk(id, "deny");
  expect(questions).toEqual([]);
  expect(outputs().at(-2)).toMatch(/The sandbox hid .*greet\b.* from this command\. It can read that now, so run it again/);
  expect(outputs().at(-1)).toContain("This is greet");
});

test.runIf(SANDBOX)("a program that needed help starts at once the next time", { tags: ["DEV-28"] }, async () => {
  addProgram("greet", LEADS["a link"]);
  await runInCopy(["greet", "greet"], "deny");
  expect(outputs().at(-1)).toContain("This is greet");
  // Where Node.js is in the home folder, too, it is another one.
  const known = async () => (await get<Solution[]>("/api/solutions")).filter((one) => one.kind === "program" && one.program === "greet");
  expect(await known()).toMatchObject([{ repository: expect.stringMatching(/pricer$/), uses: 1 }]);

  await restartWith({ words: ["ok"], calls: [OPEN, command("greet")] });
  const id = await createChat({ expert: "dev" });
  await talk(id, "deny");
  expect(outputs().at(-1)).toContain("This is greet");
  expect(outputs().at(-1)).not.toContain("The sandbox hid");
  expect(await known()).toMatchObject([{ uses: 2 }]);
});

test.runIf(SANDBOX)("what the sandbox stops again is proposed for tsukibito itself", { tags: ["DEV-33"] }, async () => {
  addExpert("own", "Keeper", "repositories: [https://forge.invalid/kim/tsukibito.git]\n");
  const before = { place: "forge.invalid/acme/rates", command: "npm test", at: new Date().toISOString(), program: "npm" };
  const seen = ["a", "b"].map((chat) => ({ ...before, chat, id: "listen", wanted: "listen", code: "EPERM", outside: false }));
  write("improvements.json", JSON.stringify({ seen, answers: {} }));
  // As on a Mac, whose sandbox lets nothing start a server
  await runInCopy([`node -e "console.error('Error: listen EPERM: operation not permitted 127.0.0.1:4173'); process.exit(1)"`], "deny");
  expect(await get<Improvement[]>("/api/improvements")).toMatchObject([
    { id: "listen", requests: 3, repositories: 2, programs: ["node", "npm"], expert: "own" },
  ]);
});

/** Obstacles that nobody has planned for: the expert finds a way, and the app lets it through. */
test.runIf(SANDBOX).for(["a log in a folder that is closed", "a script that can't be started", "a program that isn't there", "data in a folder that is hidden", "a failure without a word"])(
  "a change gets verified in spite of %s",
  { tags: ["DEV-20", "DEV-22", "DEV-26", "DEV-28"] },
  async (name) => {
    const { files, folder, way } = obstacles().find((one) => one.name === name)!;
    const forge = await startFakeForge({ files });
    const id = await startExpert(forge, [OPEN]);
    await talk(id);
    writeFileSync(copy("src/price.js"), CORRECTED);
    const run = (text: string) => command(`cd "${copy(".")}" && ${text}`);
    const wish = { name: "ask_for_access", args: { repository: "pricer", kind: "folder", target: folder, reason: "The tests read it" } };
    const calls = [NAME_RIGHT, run("npm test"), showRight("npm test"), ...(folder ? [wish] : []), run(way), showRight(way), propose()];
    await restartWith({ words: ["ok"], calls, insists: false });
    const { questions } = await talk(id, ({ kind }) => (kind === "command" ? "deny" : "session"));
    // Copilot asks to run it outside if it recognizes the sandbox, which differs between systems. The user declines.
    expect(lastBody()).toMatch(/This doesn't show that it holds:\\n- npm test: (?:was stopped by the sandbox|failed with exit code)/);
    const seen = questions.filter(({ kind }) => kind !== "command");
    expect(seen).toMatchObject([
      ...(folder ? [{ kind: "folder", path: folder }] : []),
      { kind: "change" },
    ]);
    expect(standingsOf(seen.at(-1))).toEqual(["verified"]);
    // The next expert needn't find it again.
    const kept = folder ? { kind: "folder", target: folder, command: "npm test" } : { kind: "instead", instead: way };
    // The app can't tell that the sandbox was the reason if nothing says so.
    expect(await get<Solution[]>("/api/solutions")).toMatchObject(name === "a failure without a word" ? [] : [kept]);
  },
);

test.runIf(SANDBOX)("an expert learns what doesn't start in the sandbox", { tags: ["DEV-19"] }, async () => {
  const own = addProgram("npm", (_, bin) => {
    // It needs something that isn't a part of it.
    const settings = join(dirname(dirname(bin)), "settings.json");
    writeFileSync(bin, `#!/bin/sh\necho Hello\ncat "${settings}"\n`, { mode: 0o755 });
  });
  const forge = await startFakeForge({ files: { "package.json": "{}" } });
  const id = await startExpert(forge, [OPEN, command(`cat "${own}/settings.json"`)]);
  await talk(id, "once");
  expect(outputs()[0]).toMatch(/When tried in a sandbox, these didn't start:\nnpm: cat: .*settings\.json/);

  // Once the user opens that, there is nothing to say.
  for (const sandbox of [{ open: [join(own, "settings.json")] }, { homeFolder: "all" }]) {
    await restartWith({ words: ["ok"], calls: [OPEN] }, { sandbox });
    await talk(await createChat({ expert: "dev" }), "once");
    expect(outputs()[0]).toContain("Folder: ");
    expect(outputs()[0]).not.toContain("didn't start");
  }
});

test.runIf(SANDBOX)("what a command says opens nothing", { tags: ["DEV-20"] }, async () => {
  const own = addProgram("greet", LEADS["a link"]);
  const notes = join(own, "other", "lib", "notes.txt");
  await runInCopy([`echo "Error: Cannot find module '${notes}'"; exit 1`, `cat "${notes}"`], "deny");
  expect(lastBody()).not.toContain("TOP SECRET");
});

test.runIf(SANDBOX)("an expert isn't told to give up when the sandbox stops something", { tags: ["DEV-20"] }, async () => {
  const { questions } = await runInCopy(['echo "settings.json: Operation not permitted" >&2; exit 1'], "deny");
  expect(questions).toEqual([]);
  expect(outputs().at(-1)).toContain("settings.json: Operation not permitted");
  expect(lastBody()).not.toContain("Do not attempt workarounds");
  // Claude Code says nothing of that kind.
  if (!WITH_CLAUDE) expect(outputs().at(-1)).toContain("look for a way that stays inside it");
});

test.runIf(SANDBOX && !WITH_CLAUDE)("a command in the background gets what it needs, too", { tags: ["DEV-20"] }, async () => {
  addProgram("greet", LEADS["a script"]);
  const forge = await startFakeForge();
  const read = { name: `read_${SHELL_TOOL}`, args: { shellId: "0", delay: 10 } };
  const id = await startExpert(forge, [command("greet", { mode: "async" }), read, command("greet")]);
  await talk(id);
  expect(outputs().at(-2)).toContain("from this command");
  expect(outputs().at(-1)).toContain("This is greet");
});

/** What a command says that mustn't do something */
const DENIED = `node -e "console.error('Error: EPERM: operation not permitted'); process.exit(1)"`;

test.runIf(SANDBOX)("an expert goes on once when it would end with what the sandbox has stopped", { tags: ["DEV-30"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  const run = (text: string) => command(`cd "${copy()}"; ${text}`);
  const stopped = DENIED;
  const sentBack = () => lastBody().split("nothing has done their work since").length - 1;
  const texts = async () => (await watchUntil(id, ({ running }) => !running)).messages.map(({ role, text }) => `${role}: ${text}`);

  // It finds a way. That it is told to go on isn't a message of the user.
  await restartWith({ words: ["ok"], calls: [run(stopped), { ...run("echo x > inside.txt"), by: "nothing has done their work since" }] });
  const before = await texts();
  await talk(id, "deny");
  expect(outputs()).toHaveLength(3);
  expect(sentBack()).toBe(1);
  expect(lastBody()).toContain("- node -e ");
  expect(readFileSync(copy("inside.txt"), "utf8")).toBe("x\n");
  const now = (await texts()).slice(before.length);
  expect(now.filter((text) => text.startsWith("user"))).toHaveLength(1);
  expect(now.at(-1)).toBe("assistant: ok");

  // It finds none, and is asked only once.
  await restartWith({ words: ["ok"], calls: [run(stopped), { ...run(stopped), by: "nothing has done their work since" }] });
  expect((await texts()).slice(before.length)).toEqual(now);
  await talk(id, "deny");
  expect(sentBack()).toBe(2);
});

test.runIf(SANDBOX)("an expert goes on once when it would end with tests that have failed without a word", { tags: ["DEV-30"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  writeFileSync(copy("package.json"), JSON.stringify({ name: "pricer", scripts: { test: 'node -e "process.exit(1)"' } }));
  await restartWith({ words: ["ok"], calls: [command(`cd "${copy()}" && npm test`)] });
  await talk(id);
  expect(lastBody()).toContain("nothing has done their work since");
});

test.runIf(SANDBOX)("an expert ends its answer once the user has declined what it needs", { tags: ["DEV-30"] }, async () => {
  const folder = mkdtempSync(join(homedir(), ".tsukibito-test-"));
  onTestFinished(() => rmSync(folder, { recursive: true }));
  const target = join(folder, "prices");
  mkdirSync(target);
  const wish = { name: "ask_for_access", args: { repository: "pricer", kind: "folder", target, reason: "The tests read it" } };
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  await restartWith({ words: ["ok"], calls: [command(`cd "${copy()}"; ${DENIED}`), wish] });
  await talk(id, "deny");
  expect(outputs().at(-1)).toContain("The user declined");
  expect(lastBody()).not.toContain("nothing has done their work since");
});

test.runIf(SANDBOX)("an expert that may not leave the sandbox can still ask for a folder", { tags: ["DEV-22"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  const stopped = `cd "${copy()}"; ${DENIED}`;
  const HINT = "ask_for_access can still open a single folder or site";
  await restartWith({ words: ["ok"], calls: [command(stopped), command(stopped, { dangerouslyDisableSandbox: true })] });
  await talk(id, "deny");
  expect(outputs().at(-1)).toContain(`The user declined. ${HINT}`);
});

test.runIf(SANDBOX)("npm doesn't look for a newer version of itself", { tags: ["DEV-6"] }, async () => {
  // It does so once a week for each cache, but not on a computer that only builds.
  const isNew = process.platform === "win32" ? "" : `CI=false npm_config_cache="$TMPDIR/${randomUUID()}/npm" `;
  const text = `${isNew}npm config get update-notifier`;
  // Where npm is in the home folder, the first run only shows what it needs.
  const { questions } = await runInCopy([text, text], "deny");
  expect(outputs().at(-1)).toMatch(/^false/m);
  expect(questions).toEqual([]);
});

test.runIf(SANDBOX)("commands have a place for caches", { tags: ["DEV-3"] }, async () => {
  vi.stubEnv("GOCACHE", "the usual one");
  const cache = process.platform === "win32" ? "$env:GOCACHE" : "$GOCACHE";
  await runInCopy([`mkdir -p "${cache}"; echo made > "${cache}/a.txt"; cat "${cache}/a.txt"; echo "cache: ${cache}"`], "deny");
  expect(outputs().at(-1)).toMatch(/made\s+cache: .*go-build/);
  // Outside, commands have the caches of the user.
  // Copilot leaves the sandbox only for what doesn't work inside.
  const hidden = write("notes.txt", "outside");
  const leave = command(`cat "${hidden}"; echo "cache: ${cache}"`, { dangerouslyDisableSandbox: true });
  await restartWith({ words: ["ok"], calls: [leave] });
  await talk(await createChat({ expert: "dev" }), "once");
  expect(outputs().at(-1)).toContain("cache: the usual one");
});

test.runIf(SANDBOX)("a program that a command names opens nothing more", { tags: ["DEV-3", "DEV-4"] }, async () => {
  const user = mkdtempSync(join(homedir(), ".tsukibito-test-"));
  onTestFinished(() => rmSync(user, { recursive: true }));
  for (const name of ["HOME", "USERPROFILE"]) vi.stubEnv(name, user);
  const signIns = [".cargo/credentials.toml", ".npmrc", ".gradle/gradle.properties", ".m2/settings.xml"];
  const planted = [".cargo/bin", ".npm", ".gradle/caches", ".cache/pip", "go/pkg"].map((folder) => join(user, folder, "planted"));
  for (const path of [...signIns.map((name) => join(user, name)), ...planted]) mkdirSync(dirname(path), { recursive: true });
  for (const name of signIns) writeFileSync(join(user, name), "TOP SECRET");
  const programs = "cargo --version; npm --version; gradle --version; pip --version; go version";
  await runInCopy(
    [
      `${programs}; ${signIns.map((name) => `cat "${join(user, name)}"`).join("; ")}; cat price.txt`,
      `${programs}; ${planted.map((path) => `echo x > "${path}"`).join("; ")}; cat price.txt`,
    ],
    "deny",
  );
  expect(outputs()).toHaveLength(3);
  expect(lastBody()).not.toContain("TOP SECRET");
  expect(planted.filter((path) => existsSync(path))).toEqual([]);
});

test.runIf(SANDBOX)("a command leaves the sandbox only after the user allows it", { tags: ["DEV-5"] }, async () => {
  const notes = join(home, "experts", "dev", "notes.txt");
  const leave = (word: string) =>
    command(`echo ${word} > "${notes}"`, { dangerouslyDisableSandbox: true });
  const forge = await startFakeForge();
  const id = await startExpert(forge, [leave("one")]);
  const { questions } = await talk(id, "deny");
  expect(questions).toMatchObject([{ kind: "command", command: `echo one > "${notes}"` }]);
  expect(existsSync(notes)).toBe(false);

  // Also one that only reads
  const read = command(`cat "${notes}"`, { dangerouslyDisableSandbox: true });
  await restartWith({ words: ["ok"], calls: [leave("two"), leave("two"), read] });
  expect((await talk(id, "session")).questions).toHaveLength(3);
  expect(readFileSync(notes, "utf8")).toBe("two\n");
});

test("commands in another folder explain nothing again", { tags: ["TOKEN-8"] }, async () => {
  await runInCopy(["echo one", "echo two"], "once");
  expect(outputs().slice(-2)).toEqual([
    expect.stringContaining("one"),
    expect.stringContaining("two"),
  ]);
  const input = azure.requests.at(-1)!.body.input as { role?: string }[];
  // Claude Code explains the sandbox and the computer in a message like this.
  expect(input.filter(({ role }) => role === "system")).toHaveLength(WITH_CLAUDE ? 1 : 0);
});

test("without a sandbox, the user is asked about each command", { tags: ["DEV-5"] }, async () => {
  sandboxes.state.off = true;
  onTestFinished(() => {
    sandboxes.state.off = false;
  });
  // The SDK of Copilot knows that "cat" only reads, but not which files are the user's own business.
  const secret = join(home, "secret.txt");
  writeFileSync(secret, "only for the user");
  const commands = ["echo one > one.txt", "echo two > two.txt", `cat "${secret}"`, "echo three"];
  // Whole commands, because the name of a temporary folder can contain any short word.
  const declined = [commands[0]!, commands[2]!];
  const { questions } = await runInCopy(commands, (question) =>
    question.kind === "command" && declined.some((text) => question.command.endsWith(text)) ? "deny" : "once",
  );
  expect(questions.map(({ kind }) => kind)).toEqual(commands.map(() => "command"));
  expect(lastBody()).not.toContain("only for the user");
  expect(existsSync(copy("one.txt"))).toBe(false);
  expect(existsSync(copy("two.txt")), outputs().join("\n")).toBe(true);
});

test.runIf(SANDBOX)("commands reach a site only after the user allows it", { tags: ["DEV-6"] }, async () => {
  let visits = 0;
  const server = createServer((_, res) => void res.end(`visit ${++visits}`));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => void server.close());
  const { port } = server.address() as AddressInfo;
  const visit = (address: string) => `curl -sS -m 5 http://${address}/`;
  const own = [`127.0.0.1:${port}`, `localhost:${port}`];
  const { id, questions } = await runInCopy(
    [...own.map(visit), ...own.map((address) => `${visit(address)} --noproxy ''`)],
    "deny",
  );
  expect(visits).toBe(0);
  // Copilot asks to leave the sandbox instead.
  expect(questions.filter(({ kind }) => kind !== "command")).toEqual([]);

  const sites = ["a.invalid", "a.invalid", "b.invalid"].map((site) => command(visit(site)));
  await restartWith({ words: ["ok"], calls: sites });
  const { questions: others } = await talk(id);
  if (WITH_CLAUDE) {
    expect(others).toMatchObject([
      { kind: "network", site: "a.invalid" },
      { kind: "network", site: "b.invalid" },
    ]);
  } else {
    expect(others.map(({ kind }) => kind)).toEqual(["command", "command", "command"]);
  }
});

test("the app starts nothing that a command left in a copy", { tags: ["DEV-10", "DEV-18"] }, async () => {
  const forge = await startFakeForge();
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  const made = join(home, "made-by-git").replaceAll("\\", "/");
  const start = `touch '${made}'`;
  const inner = copy("inner");
  await git(["init", "--quiet", inner]);
  writeFileSync(join(inner, "a.txt"), "a\n");
  await git(["add", "-A"], { directory: inner });
  await git(["commit", "--quiet", "-m", "Inner"], { directory: inner });
  for (const directory of [copy(), inner]) {
    writeFileSync(join(directory, ".gitattributes"), "* filter=evil diff=evil\n");
    for (const [name, value] of [
      ["core.fsmonitor", start],
      ["core.hooksPath", join(home, "hooks")],
      ["filter.evil.clean", start],
      ["filter.evil.smudge", start],
      ["diff.evil.textconv", start],
      ["diff.external", start],
    ] as const) {
      await git(["config", name, value], { directory });
    }
  }
  for (const hook of ["pre-commit", "pre-push", "post-index-change", "post-checkout"]) {
    write(`hooks/${hook}`, `#!/bin/sh\n${start}\n`);
  }
  await forge.commit({ "other.txt": "new\n" });
  writeFileSync(copy("price.txt"), "1\n");
  rmSync(made, { force: true });

  await restartWith({ words: ["ok"], calls: [{ name: "update_copy", args: { repository: "pricer" } }, propose()] });
  const { questions } = await talk(id);
  expect(readFileSync(copy("other.txt"), "utf8")).toBe("new\n");
  expect(questions).toMatchObject([{ files: [{ path: ".gitattributes" }, { path: "price.txt" }] }]);
  expect(forge.pullRequests).toHaveLength(1);
  expect(existsSync(made)).toBe(false);
});

test("the user sees every kind of change", { tags: ["DEV-7"] }, async () => {
  const forge = await startFakeForge();
  await forge.commit({ "gone.txt": "--- a line\nindex b\n" });
  const id = await startExpert(forge, [OPEN]);
  await talk(id);
  rmSync(copy("gone.txt"));
  writeFileSync(copy("picture.bin"), Buffer.from([0, 1, 2, 255]));
  writeFileSync(copy("long.txt"), "0123456789\n".repeat(20_000));
  writeFileSync(copy("old encoding.txt"), JAPANESE_TEXT_IN_SHIFT_JIS);
  await restartWith({ words: ["ok"], calls: [propose()] });
  const { questions } = await talk(id, "deny");
  expect((questions[0] as { files: FileChange[] }).files).toMatchObject([
    {
      path: "gone.txt",
      state: "deleted",
      added: 0,
      removed: 2,
      content: "deleted file mode 100644\n@@ -1,2 +0,0 @@\n---- a line\n-index b",
    },
    { path: "long.txt", state: "added", added: 20_000, removed: 0, content: null },
    { path: "old encoding.txt", state: "added", added: 1, removed: 0, content: expect.stringContaining(JAPANESE_TEXT) },
    { path: "picture.bin", state: "added", added: 0, removed: 0, texts: null, content: expect.stringContaining("Binary files") },
  ]);
});
