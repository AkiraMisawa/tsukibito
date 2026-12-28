import { chmodSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import type { Expert } from "../shared/chat.ts";
import type { Sharing, Unshared } from "../shared/sharing.ts";
import { git } from "../server/git.ts";
import { startFakeForge } from "./fake-forge.ts";
import { addExpert, write } from "./folders.ts";
import {
  changeSetting,
  createChat,
  FIRST,
  get,
  home,
  post,
  restartWith,
  watchUntil,
} from "./harness.ts";
import { PATIENCE_MS } from "./patience.ts";

const profile = (name: string) => `---\nname: ${name}\ndescription: Knows ${name}\n---\n\nBe exact.\n`;

const look = (id: string) => get<Unshared>(`/api/experts/${id}/unshared`);
const propose = (id: string, version: string, ...paths: string[]) =>
  post(`/api/experts/${id}/propose`, { version, paths });
/** Looks at the files, and proposes some of them. */
async function proposeNow(id: string, ...paths: string[]): Promise<Unshared> {
  const answer = await propose(id, (await look(id)).version, ...paths);
  expect(answer.status).toBe(200);
  return (await answer.json()) as Unshared;
}

const pathsIn = ({ files }: Unshared) => files.map(({ path }) => path);
const proposedIn = ({ files }: Unshared) => pathsIn({ files: files.filter(({ isProposed }) => isProposed) } as Unshared);
const update = async () => (await post("/api/sharing/update", {})).json() as Promise<Sharing>;
const experts = async () => (await get<Expert[]>("/api/experts")).map(({ id, shared }) => [id, shared]);

const read = (path: string) => readFileSync(join(home, path), "utf8").replaceAll("\r\n", "\n");
/** A path in the copy of the repository on this computer */
const inCopy = (path: string) => `shared/${readdirSync(join(home, "shared"))[0]}/${path}`;

/** The files with facts of own experts that shared ones have replaced */
const replaced = () =>
  readdirSync(join(home, "replaced"), { recursive: true }).filter((path) => String(path).endsWith("facts.md"));

/** Names the repository in the settings and waits until it has come in. */
async function use(repository: string, more: object = {}) {
  await changeSetting("sharing", { repository, ...more });
  const ready = { updatedAt: expect.any(String), updating: false, problem: null };
  await vi.waitFor(async () => expect(await get("/api/sharing")).toMatchObject(ready), PATIENCE_MS);
}

test("the user proposes a whole expert to the others", { tags: ["SHARE-7"] }, async () => {
  const forge = await startFakeForge();
  addExpert("stock", "Stock");
  write("experts/stock/.DS_Store", "x");
  await git(["init", "--quiet", join(home, "experts/stock/code")]);
  expect(await look("stock")).toBeNull();
  await use(forge.address);

  const [stock, index, facts, skill] = ["EXPERT.md", "knowledge/index.md", "knowledge/facts.md", "skills/count/SKILL.md"].map(
    (name) => `stock/${name}`,
  ) as [string, string, string, string];
  const seen = await look("stock");
  expect(seen).toMatchObject({ isKnown: false, proposal: null });
  expect(pathsIn(seen)).toEqual([stock, facts, index, skill]);
  expect(seen.files[1]).toMatchObject({ added: 1, removed: 0, isProposed: false, isNeeded: false });
  expect(seen.files[1]!.content).toContain("+Body of the facts about stock");
  expect(seen.files[0]).toMatchObject({ isNeeded: true });

  const { files, proposal } = await proposeNow("stock", stock, index, facts, "price.txt");
  const [pullRequest] = forge.pullRequests;
  expect(pullRequest).toMatchObject({ title: "Add Stock", base: "main", head: proposal!.branch });
  expect(pullRequest!.body).toBe(`- \`${stock}\`\n- \`${facts}\`\n- \`${index}\``);
  expect(proposal).toEqual({ branch: pullRequest!.head, url: pullRequest!.html_url, opened: true, reason: null });
  expect(await forge.read(proposal!.branch, stock)).toBe(read("experts/stock/EXPERT.md"));
  expect(await forge.read(proposal!.branch, skill)).toBeNull();
  expect(await forge.read(proposal!.branch, "price.txt")).toBe("one\ntwo\nthree\n");
  expect(files.map(({ isProposed }) => isProposed)).toEqual([true, true, true, false]);

  // It is only a proposal so far.
  expect(await forge.read("main", stock)).toBeNull();
  await update();
  expect(await experts()).toEqual([["stock", false]]);
});

test("the app ends while the server doesn't say what became of a pull request", { tags: ["SHARE-4"] }, async () => {
  const forge = await startFakeForge();
  addExpert("stock", "Stock");
  await use(forge.address);
  await proposeNow("stock", "stock/EXPERT.md");
  const asked = forge.fallSilent();
  const updating = update();
  await asked;
  await restartWith({ words: ["Yes"] });
  expect((await updating).problem).toMatchObject({ code: "git-failed" });
});

test("nothing is shared that the user hasn't seen and chosen", { tags: ["SHARE-7"] }, async () => {
  const forge = await startFakeForge();
  addExpert("stock", "Stock");
  await use(forge.address);
  const { version } = await look("stock");
  const refusal = { error: { code: "expert-changed", detail: "stock" } };
  // The others couldn't use it without its profile.
  expect(await (await propose("stock", version, "stock/knowledge/facts.md")).json()).toEqual(refusal);
  write("experts/stock/knowledge/facts.md", "Something else\n");
  const answer = await propose("stock", version, "stock/EXPERT.md", "stock/knowledge/facts.md");
  expect(answer.status).toBe(409);
  expect(await answer.json()).toEqual(refusal);
  expect(await (await propose("stock", (await look("stock")).version)).json()).toEqual(refusal);
  expect(await forge.branches()).toEqual(["main"]);
});

test("the user proposes what a shared expert has noted", { tags: ["SHARE-7"] }, async () => {
  const forge = await startFakeForge({
    files: {
      "stock/EXPERT.md": profile("Stock"),
      "stock/knowledge/pear.md": "By the box\n",
      "stock/knowledge/plum.md": "By weight\n",
      "plan/EXPERT.md": profile("Plan"),
    },
  });
  await use(forge.address);
  expect(await look("stock")).toMatchObject({ isKnown: true, files: [], proposal: null });

  write(inCopy("stock/knowledge/pear.md"), "By the crate\n");
  write(inCopy("stock/knowledge/apple.md"), "One by one\n");
  rmSync(join(home, inCopy("stock/knowledge/plum.md")));
  write(inCopy("plan/knowledge/week.md"), "Starts on Monday\n");
  // Changes of others don't hide what was noted here.
  await forge.commit({ "price.txt": "one\n" });
  await update();
  const [apple, pear, plum] = ["apple", "pear", "plum"].map((name) => `stock/knowledge/${name}.md`) as [string, string, string];
  expect(pathsIn(await look("stock"))).toEqual([apple, pear, plum]);

  const { proposal } = await proposeNow("stock", pear, plum);
  const [pullRequest] = forge.pullRequests;
  expect(pullRequest).toMatchObject({ title: "Update Stock", body: `- \`${pear}\`\n- \`${plum}\` (removed)` });
  expect(await forge.read(proposal!.branch, pear)).toBe("By the crate\n");
  expect(await forge.read(proposal!.branch, plum)).toBeNull();
  expect(await forge.read(proposal!.branch, apple)).toBeNull();
  expect(await forge.read(proposal!.branch, "plan/EXPERT.md")).toBe(profile("Plan"));
  expect(await forge.read(proposal!.branch, "plan/knowledge/week.md")).toBeNull();
  expect(read(inCopy("stock/knowledge/apple.md"))).toBe("One by one\n");
});

test("further files go into the pull request that is open", { tags: ["SHARE-8"] }, async () => {
  const forge = await startFakeForge({ files: { "stock/EXPERT.md": profile("Stock") } });
  await use(forge.address);
  const [pear, plum] = ["stock/knowledge/pear.md", "stock/knowledge/plum.md"] as const;
  write(inCopy(pear), "By the box\n");
  const { branch } = (await proposeNow("stock", pear)).proposal!;
  // A reviewer corrects it there.
  await forge.commit({ [pear]: "By the box of 12\n" }, branch);

  write(inCopy(plum), "By weight\n");
  const after = await proposeNow("stock", plum);
  expect(after.proposal!.branch).toBe(branch);
  expect(proposedIn(after)).toEqual([pear, plum]);
  expect(forge.pullRequests).toHaveLength(1);
  expect(await forge.read(branch, pear)).toBe("By the box of 12\n");
  expect(await forge.read(branch, plum)).toBe("By weight\n");

  // The others don't want it. The user can propose it again.
  forge.pullRequests[0]!.state = "closed";
  await update();
  const closed = await look("stock");
  expect(closed.proposal).toBeNull();
  expect(proposedIn(closed)).toEqual([]);
  const { branch: second } = (await proposeNow("stock", plum)).proposal!;
  expect(second).not.toBe(branch);
  expect(forge.pullRequests).toHaveLength(2);

  // Someone has deleted its branch, so the next file can't go there.
  await git(["branch", "-D", second], { directory: join(home, "forge/acme/pricer.git") });
  expect(proposedIn(await proposeNow("stock", pear))).toEqual([pear]);
  expect(forge.pullRequests).toHaveLength(3);
});

test("secrets don't get to the others with an expert", { tags: ["SAFE-14"] }, async () => {
  const forge = await startFakeForge();
  addExpert("stock", "Stock");
  write("experts/stock/knowledge/facts.md", "Open from nine\npassword: S3cr3t-Pa55\n");
  write("experts/stock/server.key", "?\n");
  await use(forge.address);
  const seen = await look("stock");
  const held = ["stock/knowledge/facts.md", "stock/server.key"];
  expect(pathsIn({ ...seen, files: seen.files.filter(({ hasSecret }) => hasSecret) })).toEqual(held);
  for (const path of held) {
    const answer = await propose("stock", seen.version, "stock/EXPERT.md", path);
    expect(await answer.json()).toEqual({ error: { code: "file-has-secret", detail: path } });
  }
  expect(await forge.branches()).toEqual(["main"]);
  const { proposal } = await proposeNow("stock", "stock/EXPERT.md");
  expect(proposal).toMatchObject({ opened: true });
});

test("the user sees what looks personal", { tags: ["SHARE-9"] }, async () => {
  const forge = await startFakeForge();
  addExpert("stock", "Stock");
  write("experts/stock/knowledge/facts.md", "See /home/kim/stock and C:\\Users\\kim\\stock\n");
  write("experts/stock/knowledge/index.md", "Ask kim@example.com\nFrom git@github.com:acme/pricer.git\n");
  // Also in a file that is too long to be shown.
  write("experts/stock/knowledge/long.md", `${"Many words\n".repeat(10_000)}Ask lee@example.com\n`);
  await use(forge.address);
  const { files } = await look("stock");
  expect(Object.fromEntries(files.map(({ path, personal }) => [path.split("/").at(-1), personal]))).toEqual({
    "EXPERT.md": [],
    "facts.md": ["/home/kim", "C:\\Users\\kim"],
    "index.md": ["kim@example.com"],
    "long.md": ["lee@example.com"],
    "SKILL.md": [],
  });
  expect(files.find(({ path }) => path.endsWith("long.md"))!.content).toBeNull();
});

test("what the others made of the files counts once they are merged", { tags: ["SHARE-10"] }, async () => {
  const forge = await startFakeForge({
    files: { "stock/EXPERT.md": profile("Stock"), "stock/knowledge/fig.md": "By weight\n" },
  });
  await use(forge.address);
  const [fig, pear, plum, lime] = ["fig", "pear", "plum", "lime"].map((name) => `stock/knowledge/${name}.md`) as [string, string, string, string];
  write(inCopy(pear), "By the box\n");
  write(inCopy(plum), "By weight\n");
  write(inCopy(lime), "One by one\n");
  rmSync(join(home, inCopy(fig)));
  await proposeNow("stock", pear, plum, fig);
  // A new thought after the proposal
  write(inCopy(plum), "By weight\n\nIn kilograms\n");
  await forge.merge({ [pear]: "By the box of 12\n", [fig]: "By the bag\n" });

  expect(await update()).toMatchObject({ problem: null });
  expect(read(inCopy(pear))).toBe("By the box of 12\n");
  expect(read(inCopy(fig))).toBe("By the bag\n");
  expect(read(inCopy(plum))).toBe("By weight\n\nIn kilograms\n");
  const now = await look("stock");
  expect(now.proposal).toBeNull();
  expect(pathsIn(now)).toEqual([lime, plum]);
  await proposeNow("stock", lime);
  expect(forge.pullRequests).toHaveLength(2);
});

test("a shared expert takes the place of the own one that it comes from", { tags: ["SHARE-10"] }, async () => {
  const forge = await startFakeForge();
  addExpert("stock", "stock");
  await use(forge.address);
  await proposeNow("stock", ...pathsIn(await look("stock")));
  await forge.merge({ "stock/knowledge/facts.md": "Corrected\n" });

  expect(await update()).toMatchObject({ problem: null });
  expect(await experts()).toEqual([["stock", true]]);
  expect(await look("stock")).toMatchObject({ isKnown: true, files: [], proposal: null });
  expect(replaced()).toHaveLength(1);
  expect(read(inCopy("stock/knowledge/facts.md"))).toBe("Corrected\n");
});

test("what the user didn't share of an expert stays when the shared one takes its place", { tags: ["SHARE-10"] }, async () => {
  const forge = await startFakeForge();
  addExpert("plan", "plan");
  await use(forge.address);
  const [profile, ...rest] = pathsIn(await look("plan"));
  expect(profile).toBe("plan/EXPERT.md");
  await proposeNow("plan", profile!);
  await forge.merge();

  expect(await update()).toMatchObject({ problem: null });
  expect(await experts()).toEqual([["plan", true]]);
  expect(replaced()).toHaveLength(1);
  // The rest is still there, and only there.
  expect(pathsIn(await look("plan"))).toEqual(rest);
  expect(read(inCopy("plan/knowledge/facts.md"))).toBe("Body of the facts about plan\n");
  expect(await forge.read("main", "plan/knowledge/facts.md")).toBeNull();
});

test("the user gets a branch if the server takes no pull requests from the app", { tags: ["SHARE-7", "SHARE-8"] }, async () => {
  const forge = await startFakeForge({ refuses: "Only from forks" });
  addExpert("stock", "Stock");
  await use(forge.address);
  const { proposal } = await proposeNow("stock", "stock/EXPERT.md");
  expect(proposal).toEqual({
    branch: expect.stringMatching(/^tsukibito\/stock-/),
    url: "https://forge.invalid/new",
    opened: false,
    reason: expect.stringContaining("Only from forks"),
  });
  expect(await forge.read(proposal!.branch, "stock/EXPERT.md")).toContain("Stock");

  // The user opens it by hand.
  const html_url = "https://forge.invalid/1";
  const { branch: head } = proposal!;
  const opened = { number: 1, user: { login: "me" }, title: "", body: "", base: "main", head, html_url };
  forge.pullRequests.push({ ...opened, state: "open", merged_at: null });
  await update();
  expect((await look("stock")).proposal).toEqual({ branch: head, url: html_url, opened: true, reason: null });
  await proposeNow("stock", "stock/knowledge/facts.md");
  expect(await forge.read(head, "stock/knowledge/facts.md")).toContain("Body");
});

test("an empty repository gets a first commit to compare with", { tags: ["SHARE-7"] }, async () => {
  const forge = await startFakeForge({ files: {} });
  addExpert("stock", "Stock");
  await use(forge.address);
  await proposeNow("stock", "stock/EXPERT.md");
  expect(forge.pullRequests).toMatchObject([{ title: "Add Stock", base: "main" }]);
  expect(await forge.read("main", "stock/EXPERT.md")).toBeNull();
  await forge.merge();
  await update();
  expect(pathsIn(await look("stock"))).toHaveLength(3);
});

test("the user sees why the repository doesn't take the files", { tags: ["SHARE-7"] }, async () => {
  const remote = join(home, "experts.git");
  await git(["init", "--quiet", "--bare", "--initial-branch=main", remote]);
  addExpert("Stock & more", "Stock");
  await use(remote, { autoUpdate: false });
  const { version } = await look("Stock%20%26%20more");
  // Somebody else is faster with the first commit.
  const other = join(home, "other");
  await git(["init", "--quiet", "--initial-branch=main", other]);
  const user = ["-c", "user.name=Kim", "-c", "user.email=kim@example.com"];
  await git([...user, "commit", "--quiet", "--allow-empty", "-m", "First"], { directory: other });
  await git(["push", "--quiet", remote, "main"], { directory: other });
  const path = "Stock & more/EXPERT.md";
  const early = await propose("Stock%20%26%20more", version, path);
  expect(await early.json()).toMatchObject({ error: { code: "not-proposed" } });

  await update();
  write("experts.git/hooks/pre-receive", "#!/bin/sh\necho 'Not today' >&2\nexit 1\n");
  chmodSync(join(remote, "hooks", "pre-receive"), 0o755);
  const refused = await propose("Stock%20%26%20more", (await look("Stock%20%26%20more")).version, path);
  expect(await refused.json()).toMatchObject({
    error: { code: "not-proposed", detail: expect.stringContaining("Not today") },
  });
  expect((await look("Stock%20%26%20more")).proposal).toBeNull();

  // A folder has no page to open a pull request.
  rmSync(join(remote, "hooks", "pre-receive"));
  const { proposal } = await proposeNow("Stock%20%26%20more", path);
  expect(proposal).toEqual({
    branch: expect.stringMatching(/^tsukibito\/stock-more-/),
    url: null,
    opened: false,
    reason: "The repository is not on a server",
  });
  expect(existsSync(join(home, "experts/Stock & more/EXPERT.md"))).toBe(true);
});

test("nothing is lost if both sides change the same lines after a proposal", { tags: ["SHARE-3", "SHARE-10"] }, async () => {
  const forge = await startFakeForge();
  addExpert("stock", "Stock");
  await use(forge.address);
  const facts = "stock/knowledge/facts.md";
  const mine = `experts/${facts}`;
  await proposeNow("stock", ...pathsIn(await look("stock")));
  write(mine, "Mine\n");
  await forge.merge({ [facts]: "Theirs\n" });

  const problem = { code: "sharing-conflict", detail: facts };
  for (let time = 0; time < 2; time++) expect(await update()).toMatchObject({ problem });
  expect(await experts()).toEqual([["stock", false]]);
  expect(read(mine)).toBe("Mine\n");
  expect(existsSync(join(home, inCopy("stock")))).toBe(false);

  write(mine, "Theirs\n");
  expect(await update()).toMatchObject({ problem: null });
  expect(await experts()).toEqual([["stock", true]]);
  expect(await look("stock")).toMatchObject({ files: [], proposal: null });
});

test("a merge counts only once its files are here", { tags: ["SHARE-2", "SHARE-10"] }, async () => {
  const forge = await startFakeForge({ files: { "stock/EXPERT.md": profile("Stock") } });
  await restartWith({ words: Array(200).fill("a "), delayMs: 100 });
  await use(forge.address);
  const [pear, plum] = ["stock/knowledge/pear.md", "stock/knowledge/plum.md"] as const;
  write(inCopy(pear), "By the box\n");
  await proposeNow("stock", pear);

  // Something else has to wait, because a reply is in progress. Then the files are merged.
  const id = await createChat({ expert: "stock" });
  await post(`/api/chats/${id}/messages`, { text: "A long story", model: FIRST });
  await watchUntil(id, ({ running }) => running);
  await forge.commit({ "price.txt": "one\n" });
  expect(await update()).toMatchObject({ waiting: true });
  await forge.merge({ [pear]: "By the box of 12\n" });
  write(inCopy(plum), "By weight\n");
  await changeSetting("sharing.autoUpdate", false);
  const answer = await propose("stock", (await look("stock")).version, plum);
  expect(await answer.json()).toMatchObject({ error: { code: "proposal-merged" } });

  await post(`/api/chats/${id}/stop`, {});
  const done = { waiting: false, updating: false, problem: null };
  await vi.waitFor(async () => expect(await get("/api/sharing")).toMatchObject(done), PATIENCE_MS);
  expect(read(inCopy("price.txt"))).toBe("one\n");
  expect(read(inCopy(pear))).toBe("By the box\n");
  await update();
  expect(read(inCopy(pear))).toBe("By the box of 12\n");
  expect(read(inCopy(plum))).toBe("By weight\n");
});

test("the shared expert comes in even if the own one is gone", { tags: ["SHARE-5", "SHARE-10"] }, async () => {
  const forge = await startFakeForge();
  addExpert("stock", "Stock");
  await use(forge.address);
  await proposeNow("stock", ...pathsIn(await look("stock")));
  await forge.merge();
  // Another computer of the user was faster, and so the personal repository removed it here.
  rmSync(join(home, "experts/stock"), { recursive: true });
  await update();
  expect(await experts()).toEqual([["stock", true]]);
  expect(await look("stock")).toMatchObject({ files: [], proposal: null });
  // A file that was left of the own one doesn't hide the shared one.
  write("experts/stock/knowledge/facts.md", "Old\n");
  expect(await experts()).toEqual([["stock", true]]);
});

test("an own expert leaves the other files of the shared one alone", { tags: ["SHARE-5", "SHARE-7"] }, async () => {
  const pear = "stock/knowledge/pear.md";
  const forge = await startFakeForge({ files: { "stock/EXPERT.md": profile("Shared"), [pear]: "By the box\n" } });
  addExpert("stock", "Own");
  await use(forge.address);
  const seen = await look("stock");
  expect(seen.isKnown).toBe(true);
  expect(pathsIn(seen)).not.toContain(pear);
  const { proposal } = await proposeNow("stock", ...pathsIn(seen));
  expect(await forge.read(proposal!.branch, "stock/EXPERT.md")).toContain("Own");
  expect(await forge.read(proposal!.branch, pear)).toBe("By the box\n");
});
