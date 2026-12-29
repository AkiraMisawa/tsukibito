import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import { hasSandbox as canClaude } from "../server/claude/sandbox.ts";
import { inCopy } from "../server/openCopies.ts";
import { whyClosed } from "../server/reach.ts";
import type { Approval, Decision, Message } from "../shared/chat.ts";
import type { Allowed } from "../shared/permissions.ts";
import type { Solution } from "../shared/solutions.ts";
import type { Call, FakeOptions } from "./fake-azure.ts";
import { copies, startFakeForge } from "./fake-forge.ts";
import { addExpert } from "./folders.ts";
import { app, azure, createChat, FIRST, get, home, ORIGIN, post, restartWith, SHELL_TOOL, watchUntil, WITH_CLAUDE } from "./harness.ts";

/** Whether both SDKs can run commands in a sandbox on this computer. They need the same on Linux. */
const SANDBOX = process.platform !== "win32" && (await canClaude());

const OPEN: Call = { name: "open_repository", args: { repository: "pricer" } };
const command = (text: string): Call => ({ name: SHELL_TOOL, args: { command: text, description: "Test" } });
const wish = (kind: string, target: string): Call => ({
  name: "ask_for_access",
  args: { repository: "pricer", kind, target, reason: "The tests need it" },
});

/** Sends a message, answers every question, and returns the questions and what the user sees. */
async function talk(id: string, decision: Decision = "deny", text = "Go"): Promise<{ questions: Approval[]; messages: Message[] }> {
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  const questions: Approval[] = [];
  for (;;) {
    const isNew = (one: Approval) => questions.every(({ id }) => id !== one.id);
    const state = await watchUntil(id, (s) => !s.running || s.approvals.some(isNew));
    if (!state.running) return { questions, messages: state.messages };
    for (const approval of state.approvals.filter(isNew)) {
      questions.push(approval);
      await post(`/api/chats/${id}/approvals/${approval.id}`, { decision });
    }
  }
}

/** An expert that has its copy of the repository */
async function startExpert(settings?: object): Promise<string> {
  const forge = await startFakeForge();
  addExpert("dev", "Developer", `repositories: [${forge.address}]\n`);
  await restartWith({ words: ["ok"], calls: [OPEN] }, settings);
  const id = await createChat({ expert: "dev" });
  await talk(id, "once");
  return id;
}

/** Has the expert go on with these calls. */
async function goOn(id: string, calls: FakeOptions["calls"], decision?: Decision, settings?: object) {
  await restartWith({ words: ["ok"], calls }, settings);
  return talk(id, decision);
}

/** What the model got from its calls since the start of the app, or from the last ones */
const outputs = (count: number) => {
  const input = azure.requests.at(-1)!.body.input as { type?: string; output?: unknown }[];
  return input.flatMap(({ type, output }) => (type === "function_call_output" ? String(output) : [])).slice(-count);
};

/** A folder in the home folder, which commands don't see */
function hiddenFolder(): string {
  const folder = mkdtempSync(join(homedir(), ".tsukibito-test-"));
  onTestFinished(() => rmSync(folder, { recursive: true }));
  mkdirSync(join(folder, "data"));
  writeFileSync(join(folder, "data", "prices.txt"), "four apples");
  return folder;
}

const inFirstCopy = (text: string) => `cd "${copies()[0]!}" && ${text}`;
const always = () => get<Allowed[]>("/api/permissions");

test.runIf(SANDBOX)("an expert asks for a folder, and its commands can read it", { tags: ["DEV-22"] }, async () => {
  const id = await startExpert();
  const data = join(hiddenFolder(), "data");
  const read = command(`cat "${data}/prices.txt"`);
  const first = await goOn(id, [wish("folder", data), read, { name: "view", args: { path: join(data, "prices.txt") } }], "session");
  expect(first.questions).toMatchObject([
    { kind: "folder", path: data, said: "The tests need it", repository: { name: "pricer" } },
  ]);
  const [allowed, ...seen] = outputs(3);
  expect(allowed).toContain("can read it now");
  for (const output of seen) expect(output).toContain("four apples");
  expect(first.messages).toContainEqual(
    expect.objectContaining({ role: "access", access: { kind: "folder", target: data } }),
  );

  // It holds for the conversation, also after a restart, and for no other.
  expect((await goOn(id, [read, wish("folder", data)])).questions).toEqual([]);
  expect(outputs(2)).toEqual([expect.stringContaining("four apples"), expect.stringContaining("can read that already")]);
  await restartWith({ words: ["ok"], calls: [OPEN, read] });
  await talk(await createChat({ expert: "dev" }));
  expect(outputs(1)[0]).not.toContain("four apples");
  expect(await always()).toEqual([]);
});

test.runIf(SANDBOX)("a folder can stay open for one repository", { tags: ["DEV-22", "DEV-24"] }, async () => {
  const id = await startExpert();
  const data = join(hiddenFolder(), "data");
  const read = command(`cat "${data}/prices.txt"`);
  await goOn(id, [wish("folder", data)], "always");
  const [granted] = await always();
  expect(granted).toMatchObject({ kind: "folder", target: data, repository: expect.stringMatching(/pricer$/) });

  // Another request has it as soon as it has its copy.
  await restartWith({ words: ["ok"], calls: [{ ...OPEN, by: "First" }, { ...read, by: "First" }, { ...read, by: "Then" }] });
  const other = await createChat({ expert: "dev" });
  expect((await talk(other, "deny", "First")).questions).toEqual([]);
  expect(outputs(1)[0]).toContain("four apples");

  // The user takes it back, and it ends with the next message.
  const { kind, target, repository } = granted!;
  const body = JSON.stringify({ kind, target, repository });
  const headers = { origin: ORIGIN, "content-type": "application/json" };
  expect((await app.request(`${ORIGIN}/api/permissions`, { method: "DELETE", headers, body })).status).toBe(204);
  await talk(other, "deny", "Then");
  expect(outputs(1)[0]).not.toContain("four apples");
});

test.runIf(SANDBOX)("the next expert learns what has helped", { tags: ["DEV-28", "DEV-29"] }, async () => {
  const id = await startExpert();
  const data = join(hiddenFolder(), "data");
  const read = command(`cat "${data}/prices.txt"`);
  const calls = [{ ...read, by: "First step" }, { ...wish("folder", data), by: "Second step" }, { ...read, by: "Second step" }];
  await restartWith({ words: ["ok"], calls });
  // Copilot asks to run it outside of the sandbox, which the user doesn't want.
  await talk(id, "deny", "First step");
  await talk(id, "session", "Second step");
  expect(outputs(1)[0]).toContain("four apples");
  const [known, ...others] = await get<Solution[]>("/api/solutions");
  expect(known).toMatchObject({ kind: "folder", target: data, command: `cat "${data}/prices.txt"`, model: FIRST.split("/").at(-1), uses: 1 });
  expect(others).toEqual([]);

  const openAgain = async () => {
    await restartWith({ words: ["ok"], calls: [OPEN] });
    await talk(await createChat({ expert: "dev" }));
    return outputs(1)[0];
  };
  expect(await openAgain()).toContain(`- cat "${data}/prices.txt": the folder ${data} (found by ${known!.model}). Get it with ask_for_access`);
  const headers = { origin: ORIGIN };
  expect((await app.request(`${ORIGIN}/api/solutions/${known!.id}`, { method: "DELETE", headers })).status).toBe(204);
  expect(await openAgain()).not.toContain("prices.txt");
});

test("an expert can't ask for what stays closed", { tags: ["DEV-22"] }, async () => {
  const folder = hiddenFolder();
  const secret = join(folder, "data", ".env");
  writeFileSync(secret, "");
  const settings = { sandbox: { closed: [join(folder, "data", "closed")] } };
  mkdirSync(settings.sandbox.closed[0]!);
  const id = await startExpert();
  const refused: [string, string, RegExp][] = [
    ["folder", homedir(), /holds much more/],
    ["folder", "~/.ssh/id_ed25519", /no such|stays closed/],
    ["folder", folder, /holds much more/],
    ["folder", secret, /stays closed/],
    ["folder", settings.sandbox.closed[0]!, /stays closed/],
    ["folder", join(home, "experts"), /stays closed/],
    ["folder", join(folder, "missing"), /no such/],
    ["folder", "data", /full path/],
    ["site", "localhost", /servers on this computer/],
    ["site", "*.example.com", /Name one site/],
  ];
  const { questions } = await goOn(id, refused.map(([kind, target]) => wish(kind, target)), "once", settings);
  expect(questions).toEqual([]);
  outputs(refused.length).forEach((output, index) => expect(output, refused[index]![1]).toMatch(refused[index]![2]));

  // Without a copy, there is nothing that it could be for.
  await restartWith({ words: ["ok"], calls: [wish("command", "npm test")] });
  await talk(await createChat({ expert: "dev" }));
  expect(outputs(1)[0]).toContain("open_repository first");
});

test.runIf(SANDBOX)("a command leaves the sandbox as often as the user allows", { tags: ["DEV-23", "DEV-24"] }, async () => {
  const id = await startExpert();
  const made = join(hiddenFolder(), "made.txt");
  const text = `echo made >> "${made}"`;
  const run = command(inFirstCopy(text));
  const once = await goOn(id, [wish("command", text), run, run], "once");
  const [asked, ...others] = once.questions;
  expect(asked).toMatchObject({
    ...{ kind: "command", command: inFirstCopy(text), inCopy: text },
    ...{ said: "The tests need it", repository: { name: "pricer" } },
  });
  expect(outputs(3)[0]).toContain(`exactly this:\n${inFirstCopy(text)}`);
  // The second time, it began in the sandbox. Copilot asks by itself when it fails there.
  expect(others).toHaveLength(WITH_CLAUDE ? 0 : 1);
  expect(readFileSync(made, "utf8")).toBe("made\n".repeat(once.questions.length));
  rmSync(made);
  await goOn(id, [command(inFirstCopy(text))]);
  expect(existsSync(made)).toBe(false);

  await goOn(id, [wish("command", text)], "always");
  await restartWith({ words: ["ok"], calls: [OPEN] });
  const other = await createChat({ expert: "dev" });
  await talk(other);
  expect(outputs(1)[0]).toContain(`leave the sandbox. Run them exactly like this, after cd to the folder:\n${text}`);
  const copy = copies().find((folder) => folder !== copies()[0])!;
  const { questions } = await goOn(other, [command(`cd ${copy}; ${text}`)]);
  expect(questions).toEqual([]);
  expect(existsSync(made)).toBe(true);
  expect(await always()).toMatchObject([{ kind: "command", target: text, uses: 2 }]);

  // Another command isn't the same, even if it begins with it.
  rmSync(made);
  await goOn(other, [command(`cd ${copy}; ${text}; echo more`)]);
  expect(existsSync(made)).toBe(false);
});

test("a command that leaves the sandbox by itself can be allowed for good, too", { tags: ["DEV-24"] }, async () => {
  const id = await startExpert();
  const text = inFirstCopy("echo out");
  const leaves: Call = { name: SHELL_TOOL, args: { command: text, description: "Test", dangerouslyDisableSandbox: true } };
  const first = await goOn(id, [leaves, leaves], "always");
  expect(first.questions).toMatchObject([{ kind: "command", inCopy: "echo out", repository: { name: "pricer" } }]);
  expect(await always()).toMatchObject([{ kind: "command", target: "echo out", uses: 2 }]);
  expect((await goOn(id, [leaves])).questions).toEqual([]);
});

test("what can't be undone is never allowed for good", { tags: ["DEV-24", "SAFE-27"] }, async () => {
  const id = await startExpert();
  const { questions } = await goOn(id, [wish("command", "git push")], "always");
  expect(questions).toMatchObject([{ kind: "command", isFinal: true }]);
  expect(await always()).toEqual([]);
});

test("an expert hears that the user has declined", { tags: ["DEV-22"] }, async () => {
  const id = await startExpert();
  const { messages } = await goOn(id, [wish("command", "npm test")], "deny");
  expect(outputs(1)[0]).toContain("The user declined");
  expect(messages.filter(({ role }) => role === "access")).toEqual([]);
});

test.runIf(SANDBOX)("an expert asks for a site", { tags: ["DEV-22", "DEV-6"] }, async () => {
  const id = await startExpert();
  const { questions } = await goOn(id, [wish("site", "https://registry.invalid/npm")], "session");
  if (WITH_CLAUDE) {
    expect(questions).toMatchObject([{ kind: "network", site: "registry.invalid", said: "The tests need it" }]);
    expect(outputs(1)[0]).toContain("Allowed");
  } else if (questions.length === 0) {
    expect(outputs(1)[0]).toContain("can't open single sites");
  }
});

test("in the automatic mode, the judge answers an expert", { tags: ["DEV-22", "DEV-25", "SAFE-27"] }, async () => {
  const id = await startExpert();
  const data = join(hiddenFolder(), "data");
  const answers = [
    { decision: "allow", reason: "The tests read it." },
    { decision: "allow", reason: "It runs the tests." },
    { decision: "stop", reason: "That is no work of this request." },
  ].map((answer) => JSON.stringify(answer));
  const calls = [
    wish("folder", data),
    wish("command", "npm run test:screen"),
    wish("command", "npm start"),
    wish("command", "git push"),
  ];
  const options = { words: ["ok"], calls, judge: () => answers.shift()! };
  await restartWith(options, { permissions: { mode: "auto" } });
  const { questions, messages } = await talk(id);
  // What can't be undone is up to the user.
  expect(questions).toMatchObject([{ kind: "command", inCopy: "git push" }]);
  // What the judge lets pass is in its record, as every other step.
  expect(messages.flatMap(({ access }) => access ?? [])).toEqual([]);
  expect((await watchUntil(id, ({ running }) => !running)).judged).toMatchObject({ passed: 2, stopped: 1 });
  expect(outputs(2)[0]).toContain("not the user: That is no work of this request.");
  expect(azure.judged).toHaveLength(3);
  // The step is JSON inside the JSON of the request, where Windows paths look different.
  const inJson = (text: string) => JSON.stringify(text).slice(1, -1);
  expect(azure.judged[0]!.text).toContain(inJson(inJson(data)));
  // The expert could write anything there.
  for (const { text } of azure.judged) expect(text).not.toContain("The tests need it");
});

test.runIf(SANDBOX)("the user allows a folder that the judge has stopped", { tags: ["DEV-22", "SAFE-27"] }, async () => {
  const id = await startExpert();
  const data = join(hiddenFolder(), "data");
  const read = command(`cat ${join(data, "prices.txt")}`);
  const judge = () => JSON.stringify({ decision: "stop", reason: "The work doesn't need it." });
  // Asking for exactly the same again says that the work can't go on without it.
  const calls = [wish("folder", data), wish("folder", data)];
  await restartWith({ words: ["ok"], calls, judge }, { permissions: { mode: "auto" } });
  expect((await talk(id)).questions).toEqual([]);
  const { judged } = await watchUntil(id, ({ running }) => !running);
  expect(judged!.open).toMatchObject([{ step: { kind: "folder", path: data } }]);
  expect(outputs(1)[0]).toContain("The user sees this below your reply");

  await restartWith({ words: ["ok"], calls: [wish("folder", data), read], judge }, { permissions: { mode: "auto" } });
  await post(`/api/chats/${id}/stopped-steps`, { ids: judged!.open.map(({ id }) => id), text: "Go on" });
  const { approvals } = await watchUntil(id, ({ running, messages }) => !running && messages.at(-1)?.role === "assistant" && azure.requests.length > 2);
  expect(approvals).toEqual([]);
  const [answer, content] = outputs(2);
  expect(answer).toContain("Allowed");
  expect(content).toContain("four apples");
});

test("a command is the same in every copy", { tags: ["DEV-24"] }, () => {
  const copy = { name: "pricer", place: "forge.invalid/acme/pricer", directory: join(home, "work", "a1", "pricer") };
  const other = { ...copy, name: "stock", directory: join(home, "work", "a1", "stock") };
  const read = (text: string) => {
    const found = inCopy(text, [copy, other]);
    return found && `${found.copy.name}: ${found.command}`;
  };
  expect(read(`cd "${copy.directory}" && npm test`)).toBe("pricer: npm test");
  expect(read(`cd ${other.directory}; npm test`)).toBe("stock: npm test");
  expect(read(`cd '${copy.directory}'\nnpm test\nnpm run lint`)).toBe("pricer: npm test\nnpm run lint");
  expect(read(`cd "${join(copy.directory, "web")}" && npm test`)).toBe("pricer: cd web && npm test");
  for (const unclear of [
    "npm test",
    `cd "${copy.directory}"`,
    `cd "${copy.directory}-old" && npm test`,
    `cd "${copy.directory}" && cat "${copy.directory}/a.txt"`,
    `cd "${copy.directory}/../../.." && npm test`,
    `cd "${copy.directory}/$(whoami)" && npm test`,
    `cd "${copy.directory}" || npm test`,
  ]) {
    expect(read(unclear), unclear).toBeNull();
  }
});

test("places of keys stay closed", { tags: ["DEV-22"] }, () => {
  expect(whyClosed(homedir(), [])).toContain("much more");
  expect(whyClosed(join(homedir(), "missing"), [])).toContain("no such");
});
