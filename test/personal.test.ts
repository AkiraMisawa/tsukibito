import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Personal } from "../shared/sharing.ts";
import {
  changeSetting as changeText,
  configPath,
  parseConfig,
  readValues,
} from "../server/configFile.ts";
import { removeFolder } from "../server/files.ts";
import { Host } from "../server/host.ts";
import { GitCopy } from "../server/gitCopy.ts";
import { Glossary } from "../server/glossary.ts";
import { comparePage } from "../server/repositoryOnWeb.ts";
import { findSecret } from "../server/secrets.ts";
import { startFakeForge } from "./fake-forge.ts";
import {
  changeSetting,
  createChat,
  FIRST,
  get,
  home,
  host,
  post,
  restartWith,
  watchUntil,
} from "./harness.ts";
import { PATIENCE_MS } from "./patience.ts";

/** Everything of a test that is outside of the folder of the app */
let folder: string;
/** Stands for the server with the repository */
let remote: string;
/** The folder of the app on another computer of the same user */
let laptop: string;
let onLaptop: Host | undefined;

const git = (directory: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Kim", "-c", "user.email=kim@example.com", ...args], {
    cwd: directory,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

const profile = (name: string) => `---\nname: ${name}\ndescription: Knows ${name}\n---\n\nBe exact.\n`;

const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const read = (path: string) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const addExpert = (id: string, name = id, where = home) =>
  write(join(where, "experts", id, "EXPERT.md"), profile(name));
const settings = (where = home) => readValues(read(configPath(where)));

const update = async () => (await post("/api/personal/update", {})).json() as Promise<Personal>;
/** Everything went well, and nothing is left to do. */
const fine = { updatedAt: expect.any(String), updating: false, waiting: false, problem: null };

/** Names the repository in the settings and waits until everything is the same. */
async function use(name = remote) {
  await changeSetting("personalRepository", name);
  await vi.waitFor(async () => expect(await get("/api/personal")).toMatchObject(fine), PATIENCE_MS);
}

/** The app on the other computer, where only the repository was named */
async function useLaptop(more: object = {}) {
  write(configPath(laptop), JSON.stringify({ personalRepository: remote, ...more }));
  onLaptop = await Host.start(laptop);
  await updateLaptop();
}

async function updateLaptop() {
  await onLaptop!.personal.update();
  onLaptop!.refresh();
  expect(onLaptop!.personal.view(() => ({}))).toMatchObject(fine);
}

const inRemote = (branch: string, path: string) =>
  git(remote, "show", `${branch}:${path}`).replaceAll("\r\n", "\n");
const filesIn = (branch: string) =>
  git(remote, "ls-tree", "-r", "--name-only", branch).trim().split("\n");
const branches = () => git(remote, "branch", "--format=%(refname:short)").trim().split("\n");

/** What the user does on the page of the repository */
function onGitHub(work: (directory: string) => void, branch = "main") {
  const directory = mkdtempSync(join(folder, "page-"));
  git(directory, "clone", "--quiet", "--branch", branch, remote, ".");
  work(directory);
  git(directory, "add", "--all");
  git(directory, "commit", "--quiet", "--allow-empty", "-m", "Change it here");
  git(directory, "push", "--quiet", "origin", `HEAD:${branch}`);
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "tsukibito-personal-"));
  remote = join(folder, "settings.git");
  laptop = join(folder, "laptop");
  git(folder, "init", "--quiet", "--bare", "-b", "main", remote);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await onLaptop?.stop();
  onLaptop = undefined;
  await removeFolder(folder);
});

test("naming a repository brings settings and experts to every computer", { tags: ["OWN-1"] }, async () => {
  await changeSetting("defaultEffort", "high");
  addExpert("stock");
  write(join(home, "experts/stock/knowledge/pear.md"), "By the box\n");
  write(join(home, "standards/numbers.md"), "---\nname: Numbers\n---\n\n- They are exact.\n");
  expect(await get("/api/personal")).toBeNull();
  await use();
  expect(filesIn("main")).toEqual([
    "config.json",
    "experts/stock/EXPERT.md",
    "experts/stock/knowledge/pear.md",
    "standards/numbers.md",
  ]);

  await useLaptop();
  expect(read(configPath(laptop))).toBe(read(configPath(home)));
  expect(onLaptop!.config.defaultEffort).toBe("high");
  expect(read(join(laptop, "experts/stock/knowledge/pear.md"))).toBe("By the box\n");
  expect(read(join(laptop, "standards/numbers.md"))).toContain("They are exact.");
  expect(existsSync(join(laptop, "replaced"))).toBe(false);
  // The folder doesn't look like a project to the tools of the agents.
  expect(existsSync(join(laptop, ".git"))).toBe(false);
});

test("what the repository has counts on a new computer, and nothing is lost", { tags: ["OWN-2"] }, async () => {
  await changeSetting("defaultEffort", "high");
  for (const id of ["stock", "same"]) addExpert(id);
  await use();

  addExpert("stock", "Old stock", laptop);
  write(join(laptop, "experts/stock/knowledge/pear.md"), "By the crate\n");
  addExpert("same", "same", laptop);
  write(join(laptop, "experts/same/.DS_Store"), "x");
  addExpert("plan", "plan", laptop);
  await useLaptop({ defaultEffort: "low" });
  expect(settings(laptop).defaultEffort).toBe("high");
  expect(read(join(laptop, "experts/stock/EXPERT.md"))).toBe(profile("stock"));
  expect(existsSync(join(laptop, "experts/stock/knowledge"))).toBe(false);

  const { replaced } = onLaptop!.personal.view(({ replaced }) => ({ replaced }))!;
  expect(readdirSync(join(replaced!, "experts"))).toEqual(["stock"]);
  expect(read(join(replaced!, "experts/stock/knowledge/pear.md"))).toBe("By the crate\n");
  expect(JSON.parse(read(join(replaced!, "config.json")))).toMatchObject({ defaultEffort: "low" });

  expect(await update()).toMatchObject({ ...fine, replaced: null });
  expect(read(join(home, "experts/plan/EXPERT.md"))).toBe(profile("plan"));
  // The user doesn't need the old files any more.
  rmSync(replaced!, { recursive: true });
  expect(onLaptop!.personal.view(({ replaced }) => ({ replaced }))).toMatchObject({ replaced: null });
});

test("taking over the repository begins again if it failed halfway", { tags: ["OWN-2", "OWN-8"] }, async () => {
  for (const id of ["plan", "stock"]) addExpert(id);
  await use();
  const saved = git(remote, "rev-parse", "main");
  addExpert("stock", "Old stock", laptop);
  // Nothing can be put aside there.
  write(join(laptop, "replaced"), "x");
  write(configPath(laptop), JSON.stringify({ personalRepository: remote }));
  onLaptop = await Host.start(laptop);
  await onLaptop.personal.update();
  expect(onLaptop.personal.view(() => ({}))!.problem).not.toBeNull();
  expect(read(join(laptop, "experts/stock/EXPERT.md"))).toBe(profile("Old stock"));

  rmSync(join(laptop, "replaced"));
  await updateLaptop();
  expect(read(join(laptop, "experts/stock/EXPERT.md"))).toBe(profile("stock"));
  expect(git(remote, "rev-parse", "main")).toBe(saved);
  expect(branches()).toEqual(["main"]);
});

test("changes are saved by themselves, with their history and nothing else", { tags: ["OWN-3"] }, async () => {
  addExpert("stock");
  write(join(home, "experts/.DS_Store"), "x");
  await use();
  await useLaptop();
  write(join(home, "experts/stock/knowledge/pear.md"), "By the box\n");
  write(join(home, "projects/move/PROJECT.md"), "---\nname: Move the stock\n---\n");
  await changeSetting("defaultEffort", "high");

  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 5 * 60_000 });
  const pear = "experts/stock/knowledge/pear.md";
  await vi.waitFor(() => expect(filesIn("tsukibito")).toContain(pear), PATIENCE_MS);
  vi.setSystemTime(Date.now() + 5 * 60_000);
  await vi.waitFor(() => expect(existsSync(join(laptop, pear))).toBe(true), 15_000);
  await vi.waitFor(() => expect(onLaptop!.config.defaultEffort).toBe("high"), PATIENCE_MS);

  expect(git(remote, "log", "-1", "--format=%s", "tsukibito").trim()).toBe("Update settings, stock");
  const saved = filesIn("tsukibito").filter((path) => path !== "config.json");
  expect(saved).toEqual(["experts/stock/EXPERT.md", pear]);
  // The folder has more than that.
  expect(readdirSync(home).length).toBeGreaterThan(4);
});

test("nothing comes in while a reply is in progress", { tags: ["OWN-3"] }, async () => {
  addExpert("stock");
  await restartWith({ words: ["a ", "b "], until: new Promise(() => {}) });
  await use();
  const id = await createChat({ expert: "stock" });
  await post(`/api/chats/${id}/messages`, { text: "A long story", model: FIRST });
  await watchUntil(id, ({ running }) => running);
  // What is new here is saved all the same.
  addExpert("plan");
  expect(await update()).toMatchObject(fine);
  expect(filesIn("tsukibito")).toContain("experts/plan/EXPERT.md");

  onGitHub((directory) => write(join(directory, "experts/stock/EXPERT.md"), profile("Warehouse")));
  expect(await update()).toMatchObject({ waiting: true });
  expect(read(join(home, "experts/stock/EXPERT.md"))).toBe(profile("stock"));
  await post(`/api/chats/${id}/stop`, {});
  await vi.waitFor(async () => expect(await get("/api/personal")).toMatchObject(fine), PATIENCE_MS);
  expect(read(join(home, "experts/stock/EXPERT.md"))).toBe(profile("Warehouse"));
});

test("changes wait on a branch until the user merges them", { tags: ["OWN-4"] }, async () => {
  addExpert("stock");
  await use();
  const main = git(remote, "rev-parse", "main");
  expect(branches()).toEqual(["main"]);

  addExpert("plan");
  expect(await update()).toMatchObject(fine);
  expect(git(remote, "rev-parse", "main")).toBe(main);
  expect(filesIn("tsukibito")).toContain("experts/plan/EXPERT.md");
  // A computer that is new has them as well.
  await useLaptop();
  expect(existsSync(join(laptop, "experts/plan/EXPERT.md"))).toBe(true);

  // The user merges them, and GitHub deletes the branch. In the meantime there is more.
  onGitHub((directory) => {
    git(directory, "fetch", "--quiet", "origin", "tsukibito");
    git(directory, "merge", "--quiet", "--squash", "FETCH_HEAD");
    write(join(directory, "README.md"), "My settings\n");
    write(join(directory, "experts/stock/knowledge/pear.md"), "By the box\n");
  });
  git(remote, "branch", "--quiet", "-D", "tsukibito");
  expect(await update()).toMatchObject(fine);
  expect(branches()).toEqual(["main"]);
  expect(read(join(home, "experts/stock/knowledge/pear.md"))).toBe("By the box\n");
  expect(existsSync(join(home, "README.md"))).toBe(false);

  await changeSetting("defaultEffort", "high");
  expect(await update()).toMatchObject(fine);
  expect(git(remote, "diff", "--name-only", "main", "tsukibito").trim()).toBe("config.json");
});

test("the app opens a pull request that the user only has to merge", { tags: ["OWN-4"] }, async () => {
  const forge = await startFakeForge({ files: {} });
  const unmerged = async () => (await update()).unmerged;
  addExpert("stock");
  await use(forge.address);
  // An empty repository gets everything on its main branch.
  expect(await unmerged()).toBeNull();
  expect(forge.pullRequests).toEqual([]);

  await changeSetting("defaultEffort", "high");
  const { html_url: url } = await vi.waitFor(async () => {
    expect(await unmerged()).not.toBeNull();
    return forge.pullRequests[0]!;
  }, PATIENCE_MS);
  expect(await unmerged()).toEqual({ url, opened: true, reason: null });
  expect(forge.pullRequests).toMatchObject([{ title: "Update settings", head: "tsukibito", base: "main" }]);

  // What is saved until then gets into it, too.
  for (const id of ["plan", "price", "report"]) addExpert(id);
  expect(await unmerged()).toMatchObject({ url });
  expect(await forge.read("tsukibito", "experts/plan/EXPERT.md")).toContain("plan");
  await forge.merge();
  expect(await unmerged()).toBeNull();
  expect(forge.pullRequests).toHaveLength(1);

  // The user doesn't want the next one. It stays closed until there is something else.
  for (const id of ["one", "two", "three", "four"]) addExpert(id);
  expect(await unmerged()).toMatchObject({ opened: true });
  expect(forge.pullRequests[1]).toMatchObject({ title: "Update four, one, three and 1 more" });
  forge.pullRequests[1]!.state = "closed";
  await update();
  expect(forge.pullRequests).toHaveLength(2);
  addExpert("five");
  await update();
  expect(forge.pullRequests).toHaveLength(3);
});

test("the settings lead to the difference if the app can't open a pull request", { tags: ["OWN-4"] }, async () => {
  const forge = await startFakeForge({ refuses: "Not for you", files: { "README.md": "Mine\n" } });
  addExpert("stock");
  await use(forge.address);
  const url = `${forge.address.replace(/\.git$/, "")}/compare/main...tsukibito?expand=1`;
  const { unmerged, problem } = await update();
  expect(unmerged).toEqual({ url, opened: false, reason: expect.stringContaining("Not for you") });
  expect(problem).toBeNull();
  expect(await forge.read("tsukibito", "experts/stock/EXPERT.md")).toContain("stock");
});

test("the settings lead to the page with the difference", { tags: ["OWN-4"] }, () => {
  const page = "https://github.com/kim/settings/compare/main...tsukibito?expand=1";
  for (const address of ["https://github.com/kim/settings.git", "git@github.com:kim/settings.git"]) {
    expect(comparePage(address, "main", "tsukibito")).toBe(page);
  }
  expect(comparePage(join("some", "folder"), "main", "tsukibito")).toBeNull();
});

test("two computers can change the same", { tags: ["OWN-5"] }, async () => {
  addExpert("stock");
  for (const name of ["pear", "plum", "fig"]) {
    write(join(home, `experts/stock/knowledge/${name}.md`), "By the box\n");
  }
  write(join(home, "experts/stock/knowledge/index.md"), "- [Pears](pear.md)\n");
  await changeSetting("defaultEffort", "low");
  await use();
  await useLaptop();

  const note = (where: string, name: string, text: string) =>
    write(join(where, `experts/stock/knowledge/${name}.md`), text);
  note(laptop, "pear", "By the crate\n");
  note(laptop, "apple", "By weight\n");
  note(laptop, "index", "- [Pears](pear.md)\n- [Apples](apple.md)\n");
  note(laptop, "fig", "By the piece\n");
  rmSync(join(laptop, "experts/stock/knowledge/plum.md"));
  await onLaptop!.changeSetting(["defaultEffort"], "medium");
  await updateLaptop();

  note(home, "pear", "By weight\n");
  note(home, "lime", "By weight\n");
  note(home, "index", "- [Pears](pear.md)\n- [Limes](lime.md)\n");
  note(home, "plum", "By the piece\n");
  rmSync(join(home, "experts/stock/knowledge/fig.md"));
  await changeSetting("defaultEffort", "high");
  expect(await update()).toMatchObject(fine);
  await updateLaptop();

  for (const where of [home, laptop]) {
    const known = (name: string) => read(join(where, `experts/stock/knowledge/${name}.md`));
    expect(known("pear")).toBe("By weight\n");
    expect(known("apple")).toBe("By weight\n");
    for (const name of ["Pears", "Apples", "Limes"]) expect(known("index").split(name)).toHaveLength(2);
    // What one has deleted and the other changed is still there.
    expect(known("plum")).toBe("By the piece\n");
    expect(known("fig")).toBe("By the piece\n");
    expect(settings(where).defaultEffort).toBe("high");
  }
  const pear = "experts/stock/knowledge/pear.md";
  const versions = ["log", "--full-history", "--format=", "-p", "tsukibito", "--", pear];
  expect(git(remote, ...versions)).toContain("+By the crate");
});

test("two computers can be the first ones", { tags: ["OWN-5", "OWN-1"] }, async () => {
  addExpert("stock");
  addExpert("plan", "plan", laptop);
  // The laptop has already looked and found an empty repository when the other one saves.
  const looked = vi.spyOn(GitCopy.prototype, "push").mockImplementationOnce(async function (
    this: GitCopy,
    ...args
  ) {
    await use();
    return this.push(...args);
  });
  await useLaptop();
  expect(looked.mock.calls.length).toBeGreaterThan(2);
  expect(await update()).toMatchObject(fine);
  for (const where of [home, laptop]) {
    expect(readdirSync(join(where, "experts")).sort()).toEqual(["plan", "stock"]);
  }
});

test("the glossary keeps the terms of both computers", { tags: ["OWN-1", "OWN-3", "OWN-5"] }, async () => {
  const add = (glossary: Glossary, write: string, ...heard: string[]) => glossary.add({ write, heard, origin: "own" });
  add(host.glossary, "PLA");
  add(host.glossary, "Vega", "vague");
  add(host.glossary, "SABR", "saber");
  await use();
  expect(git(remote, "log", "-1", "--format=%s", "main").trim()).toContain("glossary");
  await useLaptop();
  const terms = (where: string) =>
    Object.fromEntries(new Glossary(where).list([]).map(({ write, heard }) => [write, heard]));
  expect(terms(laptop)).toEqual({ PLA: [], Vega: ["vague"], SABR: ["saber"] });

  add(onLaptop!.glossary, "RTPL");
  add(onLaptop!.glossary, "SABR", "savor");
  onLaptop!.glossary.remove("Vega", []);
  await updateLaptop();
  add(host.glossary, "HPL");
  add(host.glossary, "SABR", "sabre");
  host.glossary.remove("PLA", [{ source: { kind: "expert", id: "pla", name: "PLA" }, text: "The PLA and the PLA" }]);
  expect(await update()).toMatchObject(fine);
  await updateLaptop();
  for (const where of [home, laptop]) {
    const { SABR, ...others } = terms(where);
    expect(others).toEqual({ RTPL: [], HPL: [] });
    expect(SABR!.toSorted()).toEqual(["saber", "sabre", "savor"]);
    expect(JSON.parse(read(join(where, "glossary.json"))).ignored).toEqual(["PLA"]);
  }

  // Nothing gets lost if somebody makes a mistake in the file.
  onGitHub((directory) => write(join(directory, "glossary.json"), "{ PLA }\n"), "tsukibito");
  add(host.glossary, "CVA");
  expect(await update()).toMatchObject(fine);
  expect(terms(home)).toMatchObject({ CVA: [], RTPL: [] });
});

test("settings stay readable and keep the name of the repository", { tags: ["OWN-5", "OWN-1"] }, async () => {
  await use();
  // Whoever writes this makes a mistake.
  onGitHub((directory) => write(join(directory, "config.json"), `{ "port": "many" }\n`));
  const before = settings();
  expect(await update()).toMatchObject(fine);
  expect(settings()).toEqual(before);

  // Another computer may name it in another way, or the user takes it out.
  onGitHub((directory) => {
    const path = join(directory, "config.json");
    writeFileSync(path, changeText(read(path), ["personalRepository"], undefined));
  }, "tsukibito");
  expect(await update()).toMatchObject(fine);
  expect(settings()).toEqual(before);
  expect(() => parseConfig(read(configPath(home)))).not.toThrow();
});

test("nothing is saved while the settings have a mistake", { tags: ["OWN-6"] }, async () => {
  addExpert("secret");
  await changeSetting("experts.secret.onlyHere", true);
  await use();
  const text = read(configPath(home));
  writeFileSync(configPath(home), text.replace('"onlyHere": true', '"onlyHere": tru'));
  expect(await update()).toMatchObject({ problem: { code: "config-invalid" } });
  writeFileSync(configPath(home), text);
  expect(await update()).toMatchObject(fine);
  expect(git(remote, "log", "--all", "--format=", "--name-only").trim()).toBe("config.json");
});

test("an expert can stay on this computer", { tags: ["OWN-6"] }, async () => {
  for (const id of ["stock", "secret", "cloned"]) addExpert(id);
  git(join(home, "experts/cloned"), "init", "--quiet");
  await changeSetting("experts", { secret: { onlyHere: true } });
  await use();
  await useLaptop();
  const experts = () => filesIn(branches().at(-1)!).filter((path) => path !== "config.json");
  expect(experts()).toEqual(["experts/stock/EXPERT.md"]);
  expect(await get("/api/experts")).toMatchObject([
    { id: "cloned", onlyHere: false },
    { id: "secret", onlyHere: true },
    { id: "stock", onlyHere: false },
  ]);

  // The other computer goes on with an expert that the user takes back here.
  write(join(laptop, "experts/stock/EXPERT.md"), profile("Stock of the laptop"));
  await updateLaptop();
  await changeSetting("experts.stock.onlyHere", true);
  write(join(home, "experts/stock/EXPERT.md"), profile("Stock at home"));
  expect(await update()).toMatchObject(fine);
  expect(experts()).toEqual([]);
  expect(read(join(home, "experts/stock/EXPERT.md"))).toBe(profile("Stock at home"));
  expect(read(join(home, "experts/secret/EXPERT.md"))).toBe(profile("secret"));

  await changeSetting("experts.stock.onlyHere");
  expect(await update()).toMatchObject(fine);
  expect(experts()).toEqual(["experts/stock/EXPERT.md"]);
});

test("nothing is saved where everybody can read it", { tags: ["OWN-7"] }, async () => {
  let asked = "";
  const server: Server = createServer(({ url }, response) => {
    asked = url!;
    response.end();
  }).listen(0, "127.0.0.1");
  await vi.waitFor(() => expect(server.listening).toBe(true));
  const { port } = server.address() as AddressInfo;
  await changeSetting("personalRepository", `http://127.0.0.1:${port}/kim/settings.git`);
  const problem = { code: "repository-public" };
  await vi.waitFor(async () => expect(await get("/api/personal")).toMatchObject({ problem }), PATIENCE_MS);
  expect(asked).toBe("/kim/settings.git/info/refs?service=git-upload-pack");
  server.close();
});

test("a password or a key in the settings is not saved", { tags: ["OWN-7"] }, async () => {
  await use();
  addExpert("stock");
  const server = (value: string) => ({ tickets: { command: "tickets", env: { API_KEY: value } } });
  await changeSetting("mcpServers", server("abc123"));
  const problem = { code: "settings-have-secret", detail: "mcpServers.tickets.env.API_KEY" };
  expect(await update()).toMatchObject({ problem });
  expect(filesIn("tsukibito")).toContain("experts/stock/EXPERT.md");
  onGitHub((directory) => write(join(directory, "config.json"), "{}\n"));
  expect(await update()).toMatchObject({ problem });
  expect(git(remote, "log", "--all", "-p")).not.toContain("abc123");

  vi.stubEnv("TICKETS_KEY", "abc123");
  await changeSetting("mcpServers", server("${env:TICKETS_KEY}"));
  expect(await update()).toMatchObject(fine);
  expect(inRemote("tsukibito", "config.json")).toContain("${env:TICKETS_KEY}");
});

test("passwords and keys are found in all places", { tags: ["OWN-7"] }, () => {
  const find = (server: object) => findSecret({ mcpServers: { it: server as never } });
  expect(find({ command: "it", args: ["--token=abc"] })).toBe("mcpServers.it");
  expect(find({ command: "it", args: ["--token", "abc"] })).toBe("mcpServers.it");
  expect(find({ url: "https://kim:abc@example.com" })).toBe("mcpServers.it");
  expect(find({ url: "https://a.com", headers: { Authorization: "Bearer abc" } })).toBe(
    "mcpServers.it.headers.Authorization",
  );
  expect(find({ command: "it", env: { OPTIONS: "password=abc" } })).toBe("mcpServers.it.env.OPTIONS");
  expect(find({ command: "it", env: { MAX_TOKENS: "2000" }, args: ["--port", "80", "the key idea"] })).toBeNull();
  expect(find({ command: "it", args: ["--token=${env:TOKEN}", "--token", "${env:TOKEN}"] })).toBeNull();
  expect(find({ url: "https://a.com", headers: { Authorization: "Bearer ${env:TOKEN}" } })).toBeNull();
  expect(findSecret({})).toBeNull();
});

test("the settings say that a name alone isn't enough", { tags: ["OWN-8", "SHARE-4"] }, async () => {
  await changeSetting("personalRepository", "settings");
  await changeSetting("sharing.repository", "experts");
  const problem = (detail: string) => ({ problem: { code: "repository-address-incomplete", detail } });
  expect(await update()).toMatchObject(problem("settings"));
  const sharing = await post("/api/sharing/update", {});
  expect(await sharing.json()).toMatchObject(problem("experts"));
});

test("everything stays here while the repository can't take it", { tags: ["OWN-8"] }, async () => {
  addExpert("stock");
  await use();
  const { updatedAt } = await get<Personal>("/api/personal");
  renameSync(remote, `${remote}.gone`);
  addExpert("plan");
  expect(await update()).toMatchObject({ updatedAt, problem: { code: "git-failed" } });
  renameSync(`${remote}.gone`, remote);

  const hook = join(remote, "hooks", "pre-receive");
  writeFileSync(hook, "#!/bin/sh\necho Too much >&2\nexit 1\n", { mode: 0o755 });
  const refused = await update();
  expect(refused.problem).toMatchObject({ code: "not-sent", detail: expect.stringContaining("Too much") });
  expect(branches()).toEqual(["main"]);
  expect(existsSync(join(home, "experts/plan/EXPERT.md"))).toBe(true);

  rmSync(hook);
  expect(await update()).toMatchObject(fine);
  expect(filesIn("tsukibito")).toContain("experts/plan/EXPERT.md");
});

test("another repository can be named at any time", { tags: ["OWN-1"] }, async () => {
  addExpert("stock");
  await use();
  const second = join(folder, "second.git");
  git(folder, "init", "--quiet", "--bare", "-b", "main", second);
  await use(second);
  expect(git(second, "show", "main:experts/stock/EXPERT.md")).toContain("stock");
  await changeSetting("personalRepository");
  expect(await get("/api/personal")).toBeNull();
  expect(host.config.personalRepository).toBeUndefined();
});
