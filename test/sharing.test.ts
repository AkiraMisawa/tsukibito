import { execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Expert } from "../shared/chat.ts";
import type { Sharing } from "../shared/sharing.ts";
import { parseConfig, sharedExperts } from "../server/config.ts";
import { removeFolder } from "../server/files.ts";
import {
  azure,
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

/** Stands for the server with the repository */
let remote: string;
/** What another person has on their computer */
let other: string;

const git = (directory: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Kim", "-c", "user.email=kim@example.com", ...args], {
    cwd: directory,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

/** Another person changes files and shares them with everybody. */
function share(files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(other, path)), { recursive: true });
    writeFileSync(join(other, path), text);
  }
  git(other, "add", "--all");
  git(other, "commit", "--quiet", "-m", "Share");
  git(other, "push", "--quiet", "origin", "HEAD:main");
}

const profile = (name: string) => `---\nname: ${name}\ndescription: Knows ${name}\n---\n\nBe exact.\n`;
const experts = async () => (await get<Expert[]>("/api/experts")).map(({ id, shared }) => [id, shared]);
const names = async () => (await get<Expert[]>("/api/experts")).map(({ name }) => name);
const update = async () => (await post("/api/sharing/update", {})).json() as Promise<Sharing>;
/** The copy on this computer */
const copy = () => join(home, "shared", readdirSync(join(home, "shared"))[0]!);
const inCopy = (path: string) => readFileSync(join(copy(), path), "utf8").replaceAll("\r\n", "\n");

const note = (path: string, text: string) => {
  mkdirSync(dirname(join(copy(), path)), { recursive: true });
  writeFileSync(join(copy(), path), text);
};

function addOwn(id: string) {
  mkdirSync(join(home, "experts", id), { recursive: true });
  writeFileSync(join(home, "experts", id, "EXPERT.md"), profile(id));
}

/** Names the repository in the settings and waits until its experts are there. */
async function use(more: object = {}) {
  await changeSetting("sharing", { repository: remote, ...more });
  const ready = { updatedAt: expect.any(String), updating: false, problem: null };
  await vi.waitFor(async () => expect(await get("/api/sharing")).toMatchObject(ready), PATIENCE_MS);
}

async function ask(expert: string) {
  const id = await createChat({ expert });
  await post(`/api/chats/${id}/messages`, { text: "Hello", model: FIRST });
  await watchUntil(id, ({ running, messages }) => !running && messages.length > 1);
}

/** Starts the app again with the same settings. */
async function restart() {
  await restartWith({ words: ["Yes"] }, { sharing: { repository: remote } });
}

beforeEach(() => {
  const folder = mkdtempSync(join(tmpdir(), "tsukibito-remote-"));
  remote = join(folder, "experts.git");
  other = join(folder, "other");
  git(folder, "init", "--quiet", "--bare", "-b", "main", remote);
  git(folder, "init", "--quiet", "-b", "main", other);
  git(other, "remote", "add", "origin", remote);
});

afterEach(async () => {
  vi.useRealTimers();
  await removeFolder(dirname(remote));
});

test("naming a repository is all it takes to use its experts", { tags: ["SHARE-1"] }, async () => {
  share({ "stock/EXPERT.md": profile("Stock"), "docs/guide.md": "How we work\n", "README.md": "Ours\n" });
  addOwn("mine");
  expect(await get("/api/sharing")).toBeNull();

  await use();
  expect(await experts()).toEqual([["mine", false], ["stock", true]]);
  await ask("stock");
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("Be exact.");
});

test("a repository can be named in several ways", { tags: ["SHARE-1"] }, () => {
  const find = (repository: string, more: object = {}) =>
    sharedExperts(parseConfig(JSON.stringify({ sharing: { repository }, ...more })), "home")!;
  expect(find("acme/experts").address).toBe("https://github.com/acme/experts.git");
  expect(find("acme/experts", { copilot: { host: "https://acme.ghe.com" } }).address).toBe(
    "https://acme.ghe.com/acme/experts.git",
  );
  expect(find("git@example.com:acme/experts.git").address).toBe("git@example.com:acme/experts.git");
  expect(find("~/experts").address).toBe(`${homedir()}/experts`);
  // Two repositories never share a copy.
  const [one, two] = [find("acme/experts"), find("other/experts")];
  expect(basename(one.directory)).toMatch(/^experts-/);
  expect(one.directory).not.toBe(two.directory);
});

test("a new repository can be empty at first", { tags: ["SHARE-1", "SHARE-2"] }, async () => {
  await use();
  expect(await experts()).toEqual([]);
  expect(await get("/api/sharing")).toMatchObject({ experts: 0 });
  share({ "stock/EXPERT.md": profile("Stock") });
  expect(await update()).toMatchObject({ problem: null, experts: 1 });
  expect(await experts()).toEqual([["stock", true]]);
});

test("changes of others come in by themselves", { tags: ["SHARE-2"] }, async () => {
  share({ "stock/EXPERT.md": profile("Stock") });
  await use();
  const [first] = await get<Expert[]>("/api/experts");
  expect(first!.name).toBe("Stock");

  share({ "stock/EXPERT.md": profile("Warehouse") });
  await restart();
  await vi.waitFor(async () => expect(await names()).toEqual(["Warehouse"]), PATIENCE_MS);

  share({ "stock/EXPERT.md": profile("Depot") });
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 5 * 60_000 });
  await vi.waitFor(async () => expect(await names()).toEqual(["Depot"]), PATIENCE_MS);
});

test("changes of others come in only on request if the user prefers that", { tags: ["SHARE-2"] }, async () => {
  share({ "stock/EXPERT.md": profile("Stock") });
  await use({ autoUpdate: false });
  share({ "stock/EXPERT.md": profile("Warehouse") });
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 60 * 60_000 });
  // The app looks once a second whether it is time.
  await new Promise((resolve) => setTimeout(resolve, 2500));
  expect(await names()).toEqual(["Stock"]);
  await update();
  expect(await names()).toEqual(["Warehouse"]);
});

test("changes wait while a reply is in progress", { tags: ["SHARE-2"] }, async () => {
  share({ "stock/EXPERT.md": profile("Stock") });
  await restartWith({ words: ["a ", "b "], until: new Promise(() => {}) });
  await use();
  share({ "stock/EXPERT.md": profile("Warehouse") });
  const id = await createChat({ expert: "stock" });
  await post(`/api/chats/${id}/messages`, { text: "A long story", model: FIRST });
  await watchUntil(id, ({ running }) => running);

  expect(await update()).toMatchObject({ waiting: true });
  expect(await names()).toEqual(["Stock"]);
  await post(`/api/chats/${id}/stop`, {});
  const done = { waiting: false, updating: false };
  await vi.waitFor(async () => expect(await get("/api/sharing")).toMatchObject(done), PATIENCE_MS);
  expect(await names()).toEqual(["Warehouse"]);
});

test("what was noted here stays when changes come in", { tags: ["SHARE-3"] }, async () => {
  share({ "stock/EXPERT.md": profile("Stock"), "stock/knowledge/index.md": "- [Apples](apple.md)\n" });
  await use();
  note("stock/knowledge/pear.md", "Count pears by the box\n");
  note("stock/knowledge/index.md", "- [Apples](apple.md)\n- [Pears](pear.md)\n");
  share({
    "stock/knowledge/plum.md": "Count plums by weight\n",
    "stock/knowledge/index.md": "- [Apples](apple.md)\n- [Plums](plum.md)\n",
  });

  expect(await update()).toMatchObject({ problem: null });
  expect(inCopy("stock/knowledge/pear.md")).toBe("Count pears by the box\n");
  expect(inCopy("stock/knowledge/plum.md")).toBe("Count plums by weight\n");
  const index = inCopy("stock/knowledge/index.md");
  for (const name of ["Apples", "Pears", "Plums"]) expect(index.split(name)).toHaveLength(2);
});

test("the user sees where others have changed the same lines", { tags: ["SHARE-3"] }, async () => {
  share({ "stock/EXPERT.md": profile("Stock"), "stock/knowledge/pear.md": "By the box\n" });
  await use();
  note("stock/knowledge/pear.md", "By the crate\n");
  share({ "stock/knowledge/pear.md": "By weight\n", "stock/knowledge/plum.md": "By weight\n" });

  const problem = { code: "sharing-conflict", detail: "stock/knowledge/pear.md" };
  expect(await update()).toMatchObject({ problem });
  expect(inCopy("stock/knowledge/pear.md")).toBe("By the crate\n");
  expect(existsSync(join(copy(), "stock/knowledge/plum.md"))).toBe(false);

  // The app stops in the middle of it.
  expect(() => git(copy(), "merge", "--quiet", "FETCH_HEAD")).toThrow();
  expect(inCopy("stock/knowledge/pear.md")).toContain("<<<<<<<");
  expect(await update()).toMatchObject({ problem });
  expect(inCopy("stock/knowledge/pear.md")).toBe("By the crate\n");

  // It works again once both agree.
  note("stock/knowledge/pear.md", "By weight\n");
  expect(await update()).toMatchObject({ problem: null });
  expect(existsSync(join(copy(), "stock/knowledge/plum.md"))).toBe(true);
});

test("the experts stay as they were when the repository can't be read", { tags: ["SHARE-4"] }, async () => {
  share({ "stock/EXPERT.md": profile("Stock") });
  await use();
  const { updatedAt } = await get<Sharing>("/api/sharing");
  renameSync(remote, `${remote}.gone`);
  expect(await update()).toMatchObject({ updatedAt, updating: false, problem: { code: "git-failed" } });
  expect(await experts()).toEqual([["stock", true]]);

  await changeSetting("sharing.repository", "https://kim:secret@example.com/experts.git");
  expect(await update()).toMatchObject({ updatedAt: null, problem: { code: "address-has-password" } });
});

test.for(["sharing.repository", "personalRepository"])(
  "the app ends without waiting for a server that never answers: %s",
  { tags: ["OWN-8", "SHARE-4"] },
  async (setting) => {
    const server = createServer().listen(0, "127.0.0.1");
    await once(server, "listening");
    const asked = once(server, "connection") as Promise<[Socket]>;
    const { port } = server.address() as AddressInfo;
    await changeSetting(setting, `http://127.0.0.1:${port}/experts`);
    const [socket] = await asked;
    await restartWith({ words: ["Yes"] });
    socket.destroy();
    server.close();
  },
);

test("own experts are apart from the shared ones and count more", { tags: ["SHARE-5"] }, async () => {
  share({ "stock/EXPERT.md": profile("Shared stock"), "plan/EXPERT.md": profile("Plan") });
  addOwn("stock");
  const draft = { id: "pears", name: "Pears", description: "Pears", instructions: "Count them." };
  const save = { name: "save_expert", args: { ...draft, skills: [], knowledge: [] } };
  await restartWith({ words: ["Yes"], calls: [save] });
  await use();
  expect(await names()).toEqual(["Plan", "stock"]);

  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Create it", model: FIRST });
  const { approvals } = await watchUntil(id, ({ approvals }) => approvals.length > 0);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "once" });
  await watchUntil(id, ({ running }) => !running);
  expect(await experts()).toEqual([["pears", false], ["plan", true], ["stock", false]]);
  expect(existsSync(join(copy(), "pears"))).toBe(false);
});

test("a build names the repository for its users, who can choose another or none", { tags: ["SHARE-11"] }, async () => {
  share({ "stock/EXPERT.md": profile("Stock") });
  vi.stubEnv("TSUKIBITO_EXPERTS", remote);
  await restartWith({ words: ["Yes"] });
  await vi.waitFor(async () => expect(await experts()).toEqual([["stock", true]]), PATIENCE_MS);
  await changeSetting("sharing.repository", "");
  await vi.waitFor(async () => expect(await experts()).toEqual([]), PATIENCE_MS);
  expect(await get("/api/sharing")).toBeNull();
  await changeSetting("sharing.repository", `${remote}.gone`);
  await vi.waitFor(async () => expect((await get<Sharing>("/api/sharing")).problem).not.toBeNull(), PATIENCE_MS);
});

test("a link in the repository leads nowhere", { tags: ["SAFE-6"] }, async () => {
  addOwn("mine");
  share({ "stock/EXPERT.md": profile("Stock"), "target.txt": join(home, "experts", "mine") });
  // Windows has no links that Git knows, so the link is only made in Git.
  const target = git(other, "hash-object", "-w", "target.txt").trim();
  git(other, "update-index", "--add", "--cacheinfo", `120000,${target},linked`);
  git(other, "commit", "--quiet", "-m", "Link");
  git(other, "push", "--quiet", "origin", "HEAD:main");
  await use();
  expect(await experts()).toEqual([["mine", false], ["stock", true]]);
});

test("Git is found by itself or where the settings say", { tags: ["SHARE-6"] }, async () => {
  share({ "stock/EXPERT.md": profile("Stock") });
  await changeSetting("gitPath", join(home, "no-git"));
  await changeSetting("sharing.repository", remote);
  expect(await update()).toMatchObject({ problem: { code: "git-missing" } });
  const finder = process.platform === "win32" ? "where" : "which";
  const [path] = execFileSync(finder, ["git"], { encoding: "utf8" }).split(/\r?\n/);
  await changeSetting("gitPath", path);
  expect(await update()).toMatchObject({ problem: null });
  expect(await experts()).toEqual([["stock", true]]);
});
