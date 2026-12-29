import { readdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { git } from "../server/git.ts";
import type { Question } from "../shared/chat.ts";
import type { Call } from "./fake-azure.ts";
import { copies, startFakeForge, type FakeForge } from "./fake-forge.ts";
import { azure, createChat, FIRST, home, post, restartWith, watchUntil } from "./harness.ts";
import { addDeveloper, check, passTests, propose, publish, requestOf, say, standing } from "./published.ts";

const OPEN: Call = { name: "open_repository", args: { repository: "pricer" } };
const UPDATE: Call = { name: "update_copy", args: { repository: "pricer" } };
const ROUND = propose({ title: "Round prices", description: "Not rounded", branch: "round" });
const NOTHING_NEW = "Others have pushed nothing new";

let forge: FakeForge;
beforeEach(async () => {
  forge = await startFakeForge();
});

/** A file in the copy of the first request */
const copy = (...path: string[]) => join(copies()[0]!, ...path);
const read = (...path: string[]) => readFileSync(copy(...path), "utf8");
const inCopy = async (...args: string[]) => {
  const { stdout } = await git(args, { directory: copy() });
  return stdout.toString().trim();
};
const inForge = async (...args: string[]) => (await forge.git(...args)).stdout.toString().trim();

/** Has the expert call these tools one after the other, and returns what the last request to the model has. */
async function use(id: string, ...calls: Call[]): Promise<string> {
  await restartWith({ words: ["ok"], calls });
  await say(id);
  return JSON.stringify(azure.requests.at(-1)!.body);
}

/** Has the expert propose the change, allows it, and returns what the user has seen. */
async function proposeChange(id: string): Promise<Extract<Question, { kind: "change" }>> {
  await restartWith({ words: ["ok"], calls: [ROUND] });
  await post(`/api/chats/${id}/messages`, { text: "Publish it", model: FIRST });
  const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
  const [question] = approvals;
  await post(`/api/chats/${id}/approvals/${question!.id}`, { decision: "once" });
  await watchUntil(id, (s) => !s.running && s.messages.at(-1)?.role === "assistant");
  return question as Extract<Question, { kind: "change" }> & typeof question;
}

/** An expert with a copy that nothing was published from yet */
async function openCopy(): Promise<string> {
  addDeveloper(forge);
  await restartWith({ words: ["ok"], calls: [OPEN] });
  const id = await createChat({ expert: "dev" });
  await say(id);
  return id;
}

test("a conflict is resolved in the same pull request", { tags: ["DEV-8", "DEV-11", "DEV-12", "DEV-18"] }, async () => {
  const id = await publish(forge);
  await post(`/api/chats/${id}/finish`, {});
  const asked = azure.requests.length;
  // GitHub needs a while to find out.
  await check(6);
  expect(await standing(id)).toMatchObject({ state: "done", pullRequest: { conflicts: false } });
  await forge.commit({ "price.txt": "one\ntwo\n3\n", "other.txt": "new\n" });
  await check(12);
  const conflicts = { conflicts: true, needsWork: true };
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: conflicts });
  expect(azure.requests.length).toBe(asked);

  await restartWith({ words: ["ok"], calls: [UPDATE] });
  await post(`/api/chats/${id}/feedback`, { model: FIRST });
  const { messages } = await watchUntil(id, (s) => !s.running && s.messages.at(-1)?.text === "ok");
  expect(messages.findLast(({ role }) => role === "feedback")!.text).toContain("## Conflicts");
  await check(18);
  expect((await standing(id)).pullRequest).toMatchObject({ conflicts: true, needsWork: false });
  const answer = JSON.stringify(azure.requests.at(-1)!.body);
  expect(answer).toContain("what others have pushed to main.");
  expect(answer).toContain("CONFLICT (content): Merge conflict in price.txt");
  expect(read("price.txt")).toMatch(/^<<<<<<< .+\n1\n=======\none\ntwo\n3\n>>>>>>> .+\n$/);
  expect(read("other.txt")).toBe("new\n");

  // What is unresolved doesn't get out.
  const pullRequest = forge.pullRequests[0]!;
  const before = await inForge("rev-parse", pullRequest.head);
  for (const call of [ROUND, UPDATE]) {
    expect(await use(id, call)).toContain("There are still marks of a conflict in price.txt");
  }
  expect(await inForge("rev-parse", pullRequest.head)).toBe(before);

  writeFileSync(copy("price.txt"), "1\n3\n");
  const [, commit = ""] = /git reset -q ([0-9a-f]{40})/.exec(answer)!;
  await inCopy("reset", "-q", commit);
  expect(await inCopy("status", "--porcelain")).toBe("M price.txt");
  expect(await use(id, UPDATE)).toContain(NOTHING_NEW);
  const question = await proposeChange(id);
  expect(question).toMatchObject({ takesIn: true, conflicts: ["price.txt"], files: [{ path: "price.txt" }] });

  // The server knows from the second parent that nothing is in conflict any more.
  const main = await inForge("rev-parse", "main");
  expect(await inForge("log", "-1", "--format=%P", pullRequest.head)).toBe(`${before} ${main}`);
  expect(await inForge("diff", "--name-only", `main...${pullRequest.head}`)).toBe("price.txt");
  expect(await forge.read(pullRequest.head, "price.txt")).toBe("1\n3\n");
  expect(forge.pullRequests).toHaveLength(1);
  await check(24);
  expect((await standing(id)).pullRequest).toMatchObject({ conflicts: false, needsWork: false });

  // From then on, the next change is compared with that.
  writeFileSync(copy("price.txt"), "1\n3\n4\n");
  const next = await proposeChange(id);
  expect(next).toMatchObject({ takesIn: false, conflicts: [], files: [{ path: "price.txt", added: 1, removed: 0 }] });
  // Others can bring about a new conflict. The expert may also hear of it from someone else.
  await forge.commit({ "price.txt": "one\ntwo\n4\n" });
  await check(30);
  expect((await standing(id)).pullRequest).toMatchObject(conflicts);
  await use(id, UPDATE);
  expect((await standing(id)).pullRequest).toMatchObject({ conflicts: true, needsWork: false });
});

test("tests count only with what others have changed", { tags: ["DEV-18", "DEV-26"] }, async () => {
  const id = await openCopy();
  writeFileSync(copy("price.txt"), "1\ntwo\nthree\n");
  await forge.commit({ "other.txt": "new\n" });
  await restartWith({ words: ["ok"], calls: [UPDATE, ROUND] });
  await passTests(id);
  await post(`/api/chats/${id}/messages`, { text: "Publish it", model: FIRST });
  const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
  const tests = { standing: "untested", tried: [{ command: "npm test", result: "outdated" }] };
  expect(approvals).toMatchObject([{ kind: "change", files: [{ path: "price.txt" }], tests }]);
});

test("a copy takes in what others change elsewhere", { tags: ["DEV-18"] }, async () => {
  const id = await openCopy();
  expect(await use(id, UPDATE)).toContain(NOTHING_NEW);
  writeFileSync(copy("price.txt"), "1\ntwo\nthree\n");
  await forge.commit({ "price.txt": "one\ntwo\nthree\nfour\n", "AGENTS.md": "Keep it simple\n" });
  // Nothing of it is there until the expert wants it.
  expect(read("AGENTS.md")).toBe("Keep it short\n");
  const answer = await use(id, UPDATE);
  expect(answer).toContain("There are no conflicts");
  expect(read("AGENTS.md")).toBe("Keep it simple\n");
  expect(read("price.txt")).toBe("1\ntwo\nthree\nfour\n");
  expect(await use(id, UPDATE)).toContain(NOTHING_NEW);
  const first = await proposeChange(id);
  expect(first).toMatchObject({ takesIn: false, files: [{ path: "price.txt", added: 1, removed: 1 }] });

  // The user sees everything that the pull request changes, also without a new change of the expert.
  await forge.commit({ "AGENTS.md": "Keep it clear\n" });
  await use(id, UPDATE);
  const again = await proposeChange(id);
  expect(again).toMatchObject({ takesIn: true, conflicts: [], files: [{ path: "price.txt" }] });
  expect(await forge.read(forge.pullRequests[0]!.head, "AGENTS.md")).toBe("Keep it clear\n");
});

test("conflicts in several files are all resolved before anything is published", { tags: ["DEV-18"] }, async () => {
  // Long enough for Git to know it again under another name
  const text = (first: string) => `${first}\n${"The same\n".repeat(20)}`;
  await forge.commit({ "old.txt": text("one"), "logo.png": "\0one" });
  const id = await openCopy();
  renameSync(copy("old.txt"), copy("new.txt"));
  writeFileSync(copy("new.txt"), text("1"));
  writeFileSync(copy("price.txt"), "1\n");
  writeFileSync(copy("logo.png"), "\0mine");
  await forge.commit({ "old.txt": text("I"), "price.txt": "I\n", "logo.png": "\0theirs", "free.txt": "new\n" });
  const answer = await use(id, UPDATE);
  for (const path of ["new.txt", "price.txt", "logo.png"]) expect(answer).toContain(`Merge conflict in ${path}`);
  expect(read("free.txt")).toBe("new\n");

  // The marks have another form in a file with a new name.
  expect(read("new.txt")).toMatch(/^>{7} [0-9a-f]+:old\.txt$/m);
  expect(await use(id, ROUND)).toContain("There are still marks of a conflict in new.txt, price.txt");
  writeFileSync(copy("new.txt"), text("1 or I"));
  expect(await use(id, ROUND)).toContain("There are still marks of a conflict in price.txt");
  writeFileSync(copy("price.txt"), "1 or I\n");
  // Git can't put marks into a picture, so the expert compares both.
  const [, theirs = ""] = /git show ([0-9a-f]{40}:)<path>/.exec(answer)!;
  expect(read("logo.png")).toBe("\0mine");
  expect(await inCopy("show", `${theirs}logo.png`)).toBe("\0theirs");
  const question = await proposeChange(id);
  expect(question.conflicts).toEqual(["logo.png", "new.txt", "price.txt"]);
  await check(6);
  expect((await standing(id)).pullRequest).toMatchObject({ conflicts: false });
});

test("a copy takes in what others push to its pull request", { tags: ["DEV-18"] }, async () => {
  const id = await publish(forge);
  const { head } = forge.pullRequests[0]!;
  await forge.commit({ "price.txt": "1.0\n", "notes.txt": "Rounded\n" }, head);
  await forge.commit({ "AGENTS.md": "Keep it simple\n" });
  writeFileSync(copy("price.txt"), "1.00\n");
  const refused = await use(id, ROUND);
  expect(refused).toContain("If others have pushed to this branch, call update_copy");

  // Conflicts with one branch come before those with the next.
  const first = await use(id, UPDATE);
  expect(first).toContain(`what others have pushed to ${head}.`);
  expect(first).toContain("Then call update_copy again");
  expect(read("notes.txt")).toBe("Rounded\n");
  expect(read("AGENTS.md")).toBe("Keep it short\n");
  writeFileSync(copy("price.txt"), "1.00\n");
  const second = await use(id, UPDATE);
  expect(second).toContain("what others have pushed to main.");
  expect(read("AGENTS.md")).toBe("Keep it simple\n");
  expect(await proposeChange(id)).toMatchObject({ takesIn: true, conflicts: ["price.txt"] });
  expect(await forge.read(head, "notes.txt")).toBe("Rounded\n");
  expect(await forge.read(head, "price.txt")).toBe("1.00\n");
  expect(await inForge("log", "--format=%an", `main..${head}`)).toBe("Me\nMe\nMe");
});

test("what comes after a merge has no conflicts with it", { tags: ["DEV-8", "DEV-18"] }, async () => {
  const id = await publish(forge);
  const { head } = forge.pullRequests[0]!;
  // All of its commits become one that Git doesn't know. The app hears of it only now.
  await forge.merge({ "AGENTS.md": "Keep it simple\n" });
  writeFileSync(copy("price.txt"), "2\n");
  expect(await use(id, ROUND)).toContain("Your last pull request is merged. Call update_copy");
  expect(await use(id, UPDATE)).toContain("There are no conflicts");
  expect(read("price.txt")).toBe("2\n");
  expect(read("AGENTS.md")).toBe("Keep it simple\n");
  const question = await proposeChange(id);
  expect(question).toMatchObject({ takesIn: true, conflicts: [], files: [{ path: "price.txt", added: 1, removed: 1 }] });
  expect(forge.pullRequests).toHaveLength(2);
  expect(await inForge("diff", "--name-only", `main...${head}`)).toBe("price.txt");
  await check(6);
  const { pullRequests } = await requestOf(id);
  expect(pullRequests.map(({ state, conflicts }) => [state, conflicts])).toEqual([["merged", false], ["open", false]]);
});

test.runIf(process.platform !== "win32")(
  "taking something in follows no link out of the copy",
  { tags: ["DEV-10", "DEV-18"] },
  async () => {
    await forge.commit({ "docs/a.txt": "a\n", "docs/b.txt": "b\n", ".gitignore": "out\n" });
    const id = await openCopy();
    const outside = join(home, "outside");
    renameSync(copy("docs"), outside);
    for (const name of ["docs", "out"]) symlinkSync(outside, copy(name));
    await forge.commit({ ".gitignore": "" });
    await forge.commit({ "docs/a.txt": "changed\n", "docs/c.txt": "c\n", "out/d.txt": "d\n" });
    expect(await use(id, UPDATE)).toContain("docs/a.txt deleted in yours and modified in theirs");
    expect(read("docs", "c.txt") + read("out", "d.txt")).toBe("c\nd\n");
    expect(readFileSync(join(outside, "a.txt"), "utf8")).toBe("a\n");
    expect(readdirSync(outside)).toEqual(["a.txt", "b.txt"]);
  },
);
