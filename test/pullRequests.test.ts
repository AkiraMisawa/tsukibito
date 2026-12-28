import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { ChatSummary } from "../shared/chat.ts";
import type { PullRequest } from "../shared/pullRequests.ts";
import { open, page, watchNotifications } from "./browser.ts";
import { ANSWERS, copies, startFakeForge, type FakeForge } from "./fake-forge.ts";
import { addExpert, write } from "./folders.ts";
import {
  app,
  azure,
  createChat,
  FIRST,
  get,
  host,
  ORIGIN,
  post,
  put,
  restartWith,
  watchUntil,
} from "./harness.ts";

const MINUTE = 60_000;

const CHECK = { id: 7, name: "test", status: "completed", app: { slug: "github-actions" } };
const FAILED = { ...CHECK, conclusion: "failure", output: { title: "2 tests failed", summary: null } };
const PASSED = { ...CHECK, id: 8, name: "lint", conclusion: "success", output: null };
const LOG = [
  "2026-12-27T01:02:03.0000000Z \u001b[31mExpected 2, received 2.0\u001b[0m",
  "2026-12-27T01:02:04.0000000Z ##[error]Process completed with exit code 1.",
  "2026-12-27T01:02:05.0000000Z Cleaning up",
].join("\n");

const by = (login: string, body: string, time: string) => ({
  user: { login, type: "User" },
  body,
  created_at: `2026-12-27T${time}Z`,
});

/** Has an expert open a pull request, and returns the conversation. */
async function publish(forge: FakeForge): Promise<string> {
  addExpert("dev", "Developer", `repositories: [${forge.address}]\n`);
  await restartWith({
    words: ["ok"],
    calls: [{ name: "open_repository", args: { repository: "pricer" } }],
  });
  const id = await createChat({ expert: "dev" });
  await say(id);
  writeFileSync(join(copies()[0]!, "price.txt"), "1\n");
  const change = { title: "Round prices", description: "Not rounded", branch: "round" };
  await restartWith({
    words: ["Published"],
    calls: [{ name: "propose_change", args: { repository: "pricer", ...ANSWERS, ...change } }],
  });
  await say(id);
  // The app looks at it at once. That look mustn't find a part of what a test does next.
  await check();
  return id;
}

async function say(id: string): Promise<void> {
  await post(`/api/chats/${id}/messages`, { text: "Go", model: FIRST });
  for (let answered = 0; ; answered++) {
    const { approvals } = await watchUntil(
      id,
      (s) => s.approvals.length > 0 || (!s.running && s.messages.at(-1)?.role === "assistant"),
    );
    if (!approvals[0]) return;
    await post(`/api/chats/${id}/approvals/${approvals[0].id}`, { decision: "once" });
    await watchUntil(id, (s) => !s.approvals.some((one) => one.id === approvals[0]!.id));
  }
}

/** Looks at the pull requests as if so many minutes had passed. */
async function check(minutes = 0): Promise<void> {
  await (await host.agent).pullRequests.check(Date.now() + minutes * MINUTE);
}

async function standing(id: string): Promise<{ state: string; pullRequest: PullRequest }> {
  const chats = await get<ChatSummary[]>("/api/chats");
  const { state, pullRequests } = chats.find((chat) => chat.id === id)!.request!;
  return { state, pullRequest: pullRequests[0]! };
}

test("the app says how a pull request stands until it is merged", { tags: ["DEV-11"] }, async () => {
  const forge = await startFakeForge();
  const { opinions } = forge;
  const id = await publish(forge);
  await post(`/api/chats/${id}/finish`, {});
  const asked = azure.requests.length;
  await check();
  const { url } = (await standing(id)).pullRequest;
  expect(url).toBe(forge.pullRequests[0]!.html_url);
  expect(await standing(id)).toEqual({
    state: "done",
    pullRequest: {
      ...{ url, repository: "pricer", number: 1, title: "Round prices" },
      ...{ state: "open", checks: null, failed: [] },
      ...{ comments: 0, approved: false, needsWork: false, problem: null },
    },
  });

  // Checks begin a while after the push. A failure counts once all of them have ended.
  opinions.check_runs = [FAILED, { ...PASSED, status: "in_progress", conclusion: null }];
  await check(1);
  expect(await standing(id)).toMatchObject({ state: "done", pullRequest: { checks: "running" } });
  opinions.check_runs = [PASSED];
  opinions.statuses = [{ context: "build", state: "success", description: null }];
  opinions.reviews = [
    { user: { login: "ann" }, state: "CHANGES_REQUESTED", body: "", submitted_at: "2026-12-27T01:00:00Z" },
    { user: { login: "ann" }, state: "APPROVED", body: "", submitted_at: "2026-12-27T02:00:00Z" },
  ];
  await check(2);
  const passed = { checks: "passed", approved: true, needsWork: false };
  expect(await standing(id)).toMatchObject({ state: "done", pullRequest: passed });

  // With nothing in progress, it looks less often.
  await forge.merge();
  await check(6);
  expect((await standing(id)).pullRequest.state).toBe("open");
  await check(7);
  expect((await standing(id)).pullRequest.state).toBe("merged");
  Object.assign(forge.pullRequests[0]!, { state: "open", merged_at: null });
  await check(60);
  expect((await standing(id)).pullRequest.state).toBe("merged");
  expect(azure.requests.length).toBe(asked);

  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE", headers: { origin: ORIGIN } });
  expect((await host.agent).pullRequests.of(id)).toEqual([]);
});

test("what checks and reviewers find needs the user once", { tags: ["DEV-12"] }, async () => {
  const forge = await startFakeForge();
  const { opinions } = forge;
  const id = await publish(forge);
  await post(`/api/chats/${id}/finish`, {});
  opinions.check_runs = [FAILED, PASSED];
  opinions.logs[7] = LOG;
  opinions.statuses = [{ context: "nightly", state: "failure", description: "Out of time" }];
  opinions.comments = [{ ...by("ann", "Why not two digits?", "02:00:00"), path: "price.txt", line: 1 }];
  opinions.talk = [
    by("bob", "Please add a test", "01:00:00"),
    { ...by("coverage", "97%", "03:00:00"), user: { login: "coverage", type: "Bot" } },
  ];
  await check();
  const pullRequest = { checks: "failed", failed: ["test", "nightly"], comments: 2, needsWork: true };
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest });

  const needs = await (await app.request(`${ORIGIN}/api/chats/${id}/needs`)).text();
  const parts = [
    ...["# Pull request 1: ", "### test", "2 tests failed", "Expected 2, received 2.0"],
    ...["exit code 1", "### nightly", "Out of time", "### bob", "add a test"],
    ...["### ann, price.txt:1", "two digits"],
  ];
  const places = parts.map((part) => needs.indexOf(part));
  expect(places).toEqual(places.toSorted((a, b) => a - b));
  expect(places[0]).toBe(0);
  for (const other of ["lint", "97%", "Cleaning up", "\u001b", "2026-12-27T"]) {
    expect(needs).not.toContain(other);
  }

  // Once the user has decided, only something new needs them, also after a restart.
  await post(`/api/chats/${id}/finish`, {});
  expect((await standing(id)).state).toBe("done");
  await restartWith({ words: ["ok"] });
  await check(60);
  expect(await standing(id)).toMatchObject({ state: "done", pullRequest: { comments: 0 } });
  opinions.talk.push(by("bob", "And a changelog", "04:00:00"));
  await check(120);
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { comments: 1 } });
  // A new commit has checks of its own.
  await post(`/api/chats/${id}/finish`, {});
  writeFileSync(join(copies()[0]!, "price.txt"), "2\n");
  const change = { title: "Test it", description: "With a test", branch: "round" };
  await restartWith({
    words: ["Published"],
    calls: [{ name: "propose_change", args: { repository: "pricer", ...ANSWERS, ...change } }],
  });
  await say(id);
  await post(`/api/chats/${id}/finish`, {});
  await check();
  expect(await standing(id)).toMatchObject({
    state: "waiting",
    pullRequest: { checks: "failed", comments: 0 },
  });
});

test(
  "the pull requests of a request are one click away",
  { tags: ["PROJ-24", "PROJ-26", "PROJ-28"] },
  async () => {
    const forge = await startFakeForge();
    const id = await publish(forge);
    const { id: project } = await (await post("/api/projects", { name: "Rounding" })).json();
    await put(`/api/chats/${id}/project`, { project });
    await post(`/api/chats/${id}/finish`, {});
    await put(`/api/chats/${id}/tidied`, { tidied: true });
    await open();
    await page.getByRole("link", { name: "Rounding" }).click();
    const pane = page.getByRole("complementary", { name: "Requests, tasks and files" });
    const group = (name: string) => pane.getByRole("heading", { name, exact: true });
    await group("Put away 1").waitFor();

    // It needs the user again, until the user says otherwise.
    forge.opinions.check_runs = [FAILED];
    await check(6);
    await group("Needs you 1").waitFor();
    await pane.getByText("Developer Pull request 1: 1 check has failed: test").waitFor();
    await put(`/api/chats/${id}/tidied`, { tidied: true });
    await group("Put away 1").waitFor();

    // What comes after the merge has a pull request of its own.
    await forge.merge();
    await check(12);
    writeFileSync(join(copies()[0]!, "price.txt"), "2\n");
    const change = { title: "Double prices", description: "Too low", branch: "double" };
    await restartWith({
      words: ["Published"],
      calls: [
        { name: "propose_change", args: { repository: "pricer", ...ANSWERS, ...change } },
        { name: "finish_request", args: { conclusion: "Two changes" } },
      ],
    });
    forge.opinions.check_runs = [PASSED];
    await say(id);
    await check(24);
    await group("To look at 1").waitFor();
    const link = pane.getByRole("link", { name: "pricer #2" });
    expect(await link.getAttribute("href")).toBe(forge.pullRequests[1]!.html_url);
    // Those that are merged are only counted at first.
    expect(await pane.getByRole("link", { name: "pricer #1" }).count()).toBe(0);
    await pane.getByRole("button", { name: "1 merged" }).click();
    await pane.getByRole("link", { name: "pricer #1 Round prices is merged" }).waitFor();

    await pane.getByRole("link", { name: "Developer Two changes" }).click();
    const all = pane.getByRole("button", { name: "2 pull requests 1 open" });
    await all.click();
    const list = pane.getByRole("list", { name: "2 pull requests" }).getByRole("link");
    expect(await list.allTextContents()).toEqual([
      "pricer #2Double pricesChecks have passed",
      "pricer #1Round pricesis merged",
    ]);
    await page.keyboard.press("Escape");
    await expect.poll(() => list.count()).toBe(0);
  },
);

test("the app says why it can't look at a pull request", { tags: ["DEV-11"] }, async () => {
  const forge = await startFakeForge();
  const id = await publish(forge);
  forge.opinions.hidesChecks = true;
  await check();
  expect((await standing(id)).pullRequest).toMatchObject({ checks: null, problem: null });
  write("git-credentials", "");
  await check(6);
  const { problem, state } = (await standing(id)).pullRequest;
  expect([state, problem?.code]).toEqual(["open", "unexpected"]);
});

test("the user has the expert go on with a pull request", { tags: ["DEV-11", "DEV-12"] }, async () => {
  const forge = await startFakeForge();
  const id = await publish(forge);
  await post(`/api/chats/${id}/finish`, {});
  const { told, clickLast } = await watchNotifications();
  await open();
  // Only what changes after the first list is news.
  await page.getByRole("navigation").getByRole("link", { name: "Developer" }).waitFor();
  await page.evaluate(() => sessionStorage.setItem("permission", "granted"));
  const standing = page.getByText("Pull request 1: 1 check has failed: test");
  expect(await standing.count()).toBe(0);
  forge.opinions.check_runs = [FAILED];
  forge.opinions.logs[7] = LOG;
  await check();
  await standing.waitFor();
  await expect.poll(told).toHaveLength(1);
  expect((await told())[0]).toContain("Pull request 1: 1 check has failed: test");

  await clickLast();
  const line = page.locator(".pull-request");
  await line.getByText("1 check has failed: test").waitFor();
  expect(await line.getByRole("link").getAttribute("href")).toBe(forge.pullRequests[0]!.html_url);
  await line.getByRole("button", { name: "Have Developer look at it" }).click();
  await page.getByText("pull-request.md").waitFor();
  await line.getByRole("button").waitFor({ state: "detached" });
  await watchUntil(id, (s) => !s.running);
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("Expected 2, received 2.0");
});

test("a paused project leaves its pull requests alone", { tags: ["DEV-11", "PROJ-13"] }, async () => {
  const forge = await startFakeForge();
  const id = await publish(forge);
  const { id: project } = await (await post("/api/projects", { name: "Rounding" })).json();
  await put(`/api/chats/${id}/project`, { project });
  await put(`/api/projects/${project}/state`, { state: "paused" });
  forge.opinions.check_runs = [PASSED];
  await check(6);
  expect((await standing(id)).pullRequest.checks).toBe(null);
  await put(`/api/projects/${project}/state`, { state: "active" });
  await check(6);
  expect((await standing(id)).pullRequest.checks).toBe("passed");
});
