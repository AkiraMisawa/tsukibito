import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator } from "playwright-core";
import { expect, test } from "vitest";
import { en } from "../shared/locales/en.ts";
import { explain } from "../shared/problems.ts";
import type { MergeDecision } from "../shared/pullRequests.ts";
import { open, page, person, posts, reply, send, watchNotifications } from "./browser.ts";
import { copies, startFakeForge, type FakeForge } from "./fake-forge.ts";
import { addExpert, write } from "./folders.ts";
import { app, azure, FIRST, home, host, ORIGIN, post, put, restartWith, settle, watchUntil } from "./harness.ts";
import { by, check, FAILED, LOG, PASSED, propose, publish, say, standing } from "./published.ts";

/** Decides about the pull request as it was seen last. */
async function decide(id: string, decision: MergeDecision, sha?: string): Promise<Response> {
  const { url, merge } = (await standing(id)).pullRequest;
  return post(`/api/chats/${id}/merge`, { url, sha: sha ?? merge.commit, decision });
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
      ...{ comments: 0, approved: false, conflicts: false, needsWork: false, problem: null },
      merge: { commit: expect.any(String), waitsFor: null, problem: null, done: false },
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

  // The expert gets it at the end of a message without words of the user.
  await restartWith({ words: ["Done"] });
  await post(`/api/chats/${id}/feedback`, { model: FIRST });
  const { messages } = await watchUntil(id, (s) => !s.running && s.messages.at(-1)?.text === "Done");
  const { role, text: needs, automatic } = messages.at(-2)!;
  expect([role, automatic]).toEqual(["feedback", undefined]);
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("Expected 2, received 2.0");
  const parts = [
    ...["others can write too", "# Pull request 1: ", "### test", "2 tests failed", "Expected 2, received 2.0"],
    ...["exit code 1", "### nightly", "Out of time", "### bob", "add a test"],
    ...["### ann, price.txt:1", "two digits"],
  ];
  const places = parts.map((part) => needs.indexOf(part));
  expect(places).toEqual(places.toSorted((a, b) => a - b));
  expect(places[0]).toBeGreaterThan(0);
  for (const other of ["lint", "97%", "Cleaning up", "\u001b", "2026-12-27T"]) {
    expect(needs).not.toContain(other);
  }

  // From then on, only something new needs the user, also after a restart.
  await post(`/api/chats/${id}/finish`, {});
  expect((await standing(id)).state).toBe("done");
  await restartWith({ words: ["ok"] });
  await check(60);
  expect(await standing(id)).toMatchObject({ state: "done", pullRequest: { comments: 0 } });
  opinions.talk.push(by("bob", "And a changelog", "04:00:00"));
  await check(120);
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { comments: 1 } });
  // What was written for a review counts from when that was sent.
  await post(`/api/chats/${id}/finish`, {});
  opinions.reviews = [{ id: 9, user: { login: "ann" }, state: "COMMENTED", submitted_at: "2026-12-27T05:00:00Z" }];
  opinions.comments.push({ ...by("ann", "Too short", "03:30:00"), path: "price.txt", pull_request_review_id: 9 });
  await check(180);
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { comments: 1 } });
  // A new commit has checks of its own.
  await post(`/api/chats/${id}/finish`, {});
  writeFileSync(join(copies()[0]!, "price.txt"), "2\n");
  const change = { title: "Test it", description: "With a test", branch: "round" };
  await restartWith({ words: ["Published"], calls: [propose(change)] });
  await say(id);
  await check();
  expect(await standing(id)).toMatchObject({
    state: "waiting",
    pullRequest: { checks: "failed", comments: 0, needsWork: true },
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
    const pane = page.getByRole("complementary", { name: "Threads, tasks and files" });
    const group = (name: string) => pane.getByRole("heading", { name, exact: true });
    await group("Put away 1").waitFor();

    // It needs the user again, until the user says otherwise.
    forge.opinions.check_runs = [FAILED];
    await check(6);
    await group("Needs you 1").waitFor();
    await pane.getByRole("link", { name: "Published" }).waitFor();
    const first = pane.getByRole("link", { name: "pricer #1" });
    expect(await first.locator(".alert").textContent()).toBe("1 check has failed: test");
    const box = pane.getByRole("searchbox", { name: "Search the threads" });
    await box.fill("failed");
    await first.waitFor();
    await box.fill("conflicts");
    await first.waitFor({ state: "detached" });
    await box.fill("");
    // A comment needs the user, but nothing is wrong.
    forge.opinions.check_runs = [PASSED];
    forge.opinions.talk = [by("bob", "Why?", "06:00:00")];
    await check(12);
    await first.locator(".needy", { hasText: "Checks have passed · 1 new comment" }).waitFor();
    await put(`/api/chats/${id}/tidied`, { tidied: true });
    await group("Put away 1").waitFor();

    // What comes after the merge has a pull request of its own.
    forge.opinions.talk = [];
    await forge.merge();
    await check(18);
    writeFileSync(join(copies()[0]!, "price.txt"), "2\n");
    const change = { title: "Double prices", description: "Too low", branch: "double" };
    await restartWith({
      words: ["Published"],
      calls: [
        { name: "update_copy", args: { repository: "pricer" } },
        propose(change),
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

    await pane.getByRole("link", { name: "Two changes" }).click();
    const all = pane.getByRole("button", { name: "2 pull requests 1 open" });
    await all.locator(".pull-request-icon.open").waitFor();
    await all.click();
    const list = pane.getByRole("list", { name: "2 pull requests" }).getByRole("link");
    await expect.poll(() => list.allTextContents()).toEqual([
      "pricer #2Double pricesChecks have passed",
      "pricer #1Round pricesis merged",
    ]);
    await page.keyboard.press("Escape");
    await expect.poll(() => list.count()).toBe(0);

    // One that was closed doesn't hide that the other is merged.
    forge.pullRequests[1]!.state = "closed";
    await check(30);
    const ended = pane.getByRole("button", { name: "2 pull requests none open" });
    await ended.locator(".pull-request-icon.merged").waitFor();
  },
);

test.for(["merged", "closed"])("links to a pull request show that it is %s", { tags: ["DEV-11"] }, async (state) => {
  const forge = await startFakeForge();
  const id = await publish(forge);
  const { html_url: url } = forge.pullRequests[0]!;
  await restartWith({ words: [`See [the change](${url}), [its files](${url}/files) and [another one](${url}0).`] });
  await say(id);
  await open();
  await page.evaluate((id) => (location.hash = `#${id}`), id);
  const links = (title: string) => reply().getByTitle(title, { exact: true });
  await expect.poll(() => links("is open").allTextContents()).toEqual(["the change", "its files"]);
  const isPurple = (icon: Locator) =>
    icon.evaluate((icon) => {
      const probe = document.body.appendChild(document.createElement("i"));
      probe.style.color = "var(--merged)";
      const purple = getComputedStyle(probe).color;
      probe.remove();
      return getComputedStyle(icon).stroke === purple;
    });
  const above = page.getByRole("contentinfo").getByRole("link", { name: "pricer #1" });
  expect(await isPurple(links("is open").first().locator("svg"))).toBe(false);
  expect(await isPurple(above.locator("svg"))).toBe(false);

  if (state === "merged") await forge.merge();
  else forge.pullRequests[0]!.state = "closed";
  await check(6);
  await expect.poll(() => links(`is ${state}`).allTextContents()).toEqual(["the change", "its files"]);
  expect(await isPurple(links(`is ${state}`).first().locator("svg"))).toBe(state === "merged");
  await above.getByText(`is ${state}`).waitFor();
  expect(await isPurple(above.locator("svg"))).toBe(state === "merged");
  // The app doesn't know how others stand.
  expect(await reply().getByRole("link", { name: "another one" }).locator("svg").count()).toBe(0);
});

test.for(["merged", "closed"])("a request is done once its pull request is %s", { tags: ["DEV-45"] }, async (how) => {
  const forge = await startFakeForge();
  const id = await publish(forge);
  expect((await standing(id)).state).toBe("waiting");
  if (how === "merged") await forge.merge();
  else Object.assign(forge.pullRequests[0]!, { state: "closed", closed_at: new Date().toISOString() });
  await check(6);
  expect(await standing(id)).toMatchObject({ state: "done", pullRequest: { state: how } });
  const asked = azure.requests.length;

  // What the expert asks later waits for the user, however often the app looks.
  await say(id, "And the other prices?");
  await check(60);
  expect((await standing(id)).state).toBe("waiting");
  expect(azure.requests.length).toBe(asked + 1);
});

test("what ended before the app took note of that is done as well", { tags: ["DEV-45"] }, async () => {
  const forge = await startFakeForge();
  const id = await publish(forge);
  Object.assign(forge.pullRequests[0]!, { state: "closed", closed_at: new Date().toISOString() });
  // An earlier version has seen that it was closed, but not when.
  const file = join(home, "pull-requests.json");
  const known = JSON.parse(readFileSync(file, "utf8"));
  known[id][0].state = "closed";
  writeFileSync(file, JSON.stringify(known));
  await restartWith({ words: ["ok"] });
  await check();
  expect((await standing(id)).state).toBe("done");
});

test("a request goes on after its pull request if work is left", { tags: ["DEV-45"] }, async () => {
  const forge = await startFakeForge();
  const id = await publish(forge);
  await restartWith({ words: ["Shall I go on?"], calls: [{ name: "show_steps", args: { steps: ["Prices", "Amounts"], done: 1 } }] });
  await say(id);
  await forge.merge();
  await check(6);
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { state: "merged" } });
});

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
  const card = page.getByRole("region", { name: "Needs work" });
  await card.getByText("1 check has failed: test").waitFor();
  expect(await card.getByRole("link").getAttribute("href")).toBe(forge.pullRequests[0]!.html_url);
  await card.getByRole("button", { name: "Have Developer look at it" }).click();
  await page.getByText("What is new on the pull request", { exact: true }).click();
  await page.getByText("Expected 2, received 2.0").waitFor();
  await card.waitFor({ state: "detached" });
  await watchUntil(id, (s) => !s.running);
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("Expected 2, received 2.0");
});

test("a pull request is merged into one commit once its checks have passed", { tags: ["DEV-14"] }, async () => {
  const forge = await startFakeForge();
  const { opinions } = forge;
  const id = await publish(forge);
  await post(`/api/chats/${id}/finish`, {});
  opinions.check_runs = [{ ...PASSED, status: "in_progress", conclusion: null }];
  await check();
  const before = Number((await forge.git("rev-list", "--count", "main")).stdout.toString());
  const asked = azure.requests.length;
  expect((await decide(id, "merge")).status).toBe(204);
  await check(1);
  expect((await standing(id)).pullRequest).toMatchObject({ state: "open", merge: { waitsFor: "checks" } });
  opinions.check_runs = [PASSED];
  opinions.mergeable_state = "blocked";
  await check(2);
  expect((await standing(id)).pullRequest).toMatchObject({ state: "open", merge: { waitsFor: "approval" } });

  // What someone writes when they approve is no reason to ask again.
  const at = "2026-12-27T05:00:00Z";
  opinions.reviews = [{ user: { login: "ann" }, state: "APPROVED", body: "Thanks!", submitted_at: at }];
  opinions.mergeable_state = "clean";
  await check(3);
  expect((await standing(id)).pullRequest).toMatchObject({ state: "merged", merge: { commit: null, done: true } });
  expect(await forge.read("main", "price.txt")).toBe("1\n");
  const after = Number((await forge.git("rev-list", "--count", "main")).stdout.toString());
  expect(after).toBe(before + 1);
  expect(azure.requests.length).toBe(asked);
});

test("only what the user has seen is merged", { tags: ["DEV-14"] }, async () => {
  const forge = await startFakeForge();
  const { opinions } = forge;
  const id = await publish(forge);
  await post(`/api/chats/${id}/finish`, {});
  opinions.check_runs = [PASSED];
  opinions.mergeable_state = "blocked";
  await check();
  const { commit } = (await standing(id)).pullRequest.merge;
  const agree = async () => {
    expect((await decide(id, "merge")).status).toBe(204);
    await check(60);
    expect((await standing(id)).pullRequest.merge.waitsFor).toBe("approval");
  };

  // Someone else changes it.
  await agree();
  await forge.commit({ "price.txt": "3\n" }, forge.pullRequests[0]!.head);
  opinions.mergeable_state = "clean";
  await check(120);
  const changed = { commit: expect.not.stringMatching(commit!), waitsFor: null, problem: { code: "merge-changed" } };
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { state: "open", merge: changed } });
  expect((await decide(id, "merge", commit!)).status).toBe(409);

  // A failed check and a comment need the user anyway.
  opinions.mergeable_state = "blocked";
  await agree();
  expect((await standing(id)).state).toBe("done");
  opinions.mergeable_state = "clean";
  opinions.check_runs = [FAILED];
  await check(180);
  const failed = { needsWork: true, merge: { waitsFor: null, problem: null } };
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: { state: "open", ...failed } });
  opinions.check_runs = [PASSED];
  opinions.mergeable_state = "blocked";
  await check(240);
  await agree();
  opinions.mergeable_state = "clean";
  opinions.talk = [by("bob", "Wait, please", "06:00:00")];
  await check(300);
  expect((await standing(id)).pullRequest).toMatchObject({ state: "open", comments: 1, merge: { waitsFor: null } });

  // The expert goes on.
  await post(`/api/chats/${id}/finish`, {});
  opinions.mergeable_state = "blocked";
  await agree();
  await restartWith({ words: ["ok"] });
  await say(id);
  opinions.mergeable_state = "clean";
  await check(360);
  expect((await standing(id)).pullRequest).toMatchObject({ state: "open", merge: { waitsFor: null } });

  // The user thinks again, or merges it without the app.
  opinions.mergeable_state = "blocked";
  await agree();
  expect((await decide(id, "undo")).status).toBe(204);
  expect((await decide(id, "undo")).status).toBe(409);
  opinions.mergeable_state = "clean";
  await check(420);
  expect((await standing(id)).pullRequest).toMatchObject({ state: "open", merge: { waitsFor: null } });
  expect((await decide(id, "leave")).status).toBe(204);
  await check(480);
  expect((await standing(id)).pullRequest).toMatchObject({ state: "open", merge: { commit: null } });
});

test("a request needs the user if its pull request can't be merged", { tags: ["DEV-14"] }, async () => {
  const forge = await startFakeForge();
  const { opinions } = forge;
  const id = await publish(forge);
  await post(`/api/chats/${id}/finish`, {});
  opinions.check_runs = [PASSED];
  opinions.mergeable_state = "blocked";
  await check();
  await decide(id, "merge");
  opinions.mergeable_state = "dirty";
  await check();
  const conflict = { conflicts: true, needsWork: true, merge: { waitsFor: null, problem: null } };
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: conflict });
  expect((await decide(id, "merge")).status).toBe(409);

  // GitHub looks for conflicts anew whenever something is merged.
  opinions.mergeable_state = "unknown";
  await check(6);
  expect(await standing(id)).toMatchObject({ state: "waiting", pullRequest: conflict });
  opinions.mergeable_state = "clean";
  await check(12);
  const resolved = { conflicts: false, needsWork: false };
  expect(await standing(id)).toMatchObject({ state: "done", pullRequest: resolved });

  opinions.forbids = "Squash merges are not allowed on this repository.";
  await decide(id, "merge");
  await check(18);
  const { state, pullRequest } = await standing(id);
  expect(state).toBe("waiting");
  expect(explain(en, pullRequest.merge.problem!)).toContain(opinions.forbids);
  // Once the user has seen it, it is no news anymore.
  await post(`/api/chats/${id}/finish`, {});
  expect(await standing(id)).toMatchObject({ state: "done", pullRequest: { merge: { problem: null } } });
});

const BY_DEVELOPER = "Instructions for dev";

/** Has tsukibito ask an expert in a project, and the expert open a pull request while its checks run. */
async function publishInProject(forge: FakeForge): Promise<void> {
  addExpert("dev", "Developer", `repositories: [${forge.address}]\n`);
  await restartWith({
    words: ["ok"],
    calls: [
      { by: "ask_expert", name: "ask_expert", args: { expert: "dev", title: "Round", message: "Round" } },
      { by: BY_DEVELOPER, name: "open_repository", args: { repository: "pricer" } },
    ],
  });
  await post("/api/projects", { name: "Rounding" });
  await open();
  await person("Rounding").click();
  await page.getByText("What comes first for").waitFor();
  await send("Round the prices");
  const question = page.getByRole("region", { name: "Question" });
  await question.getByRole("button", { name: "Allow" }).click();
  await page.getByText("Needs a reply.").waitFor();
  await settle();
  writeFileSync(join(copies()[0]!, "price.txt"), "1\n");
  const change = { title: "Round prices", description: "Not rounded", branch: "round" };
  await restartWith({
    words: ["Published"],
    calls: [{ by: BY_DEVELOPER, ...propose(change) }],
  });
  forge.opinions.check_runs = [{ ...PASSED, status: "in_progress", conclusion: null }];
  await page.getByText("Needs a reply.").hover();
  await page.getByRole("button", { name: "Reply to Developer" }).click();
  await send("Open a pull request");
  await question.getByText("May I open a pull request").waitFor();
  await question.getByRole("button", { name: "Allow" }).click();
}

test("the user has a pull request corrected where the work was asked for", { tags: ["DEV-12", "DEV-14"] }, async () => {
  const forge = await startFakeForge();
  const { opinions } = forge;
  await publishInProject(forge);
  const merge = page.getByRole("region", { name: "Merge" });
  await merge.waitFor();
  // The app looks when it starts, and only minutes later again if nothing is running then.
  opinions.check_runs = [FAILED];
  opinions.logs[7] = LOG;
  opinions.mergeable_state = "dirty";
  await restartWith({ words: ["Corrected"] });
  await open();
  await person("Rounding").click();

  // As long as something is wrong, nothing offers to merge.
  const card = page.getByRole("region", { name: "Needs work" });
  await card.getByRole("heading", { name: "What should happen with pricer #1?" }).waitFor();
  const link = card.getByRole("link", { name: "pricer #1" });
  await expect.poll(() => link.textContent()).toContain("1 check has failed: test · Has conflicts");
  expect(await link.getAttribute("href")).toBe(forge.pullRequests[0]!.html_url);
  expect(await merge.count()).toBe(0);
  const fix = card.getByRole("button", { name: "Have Developer look at it" });
  expect(await fix.textContent()).toContain("Recommended");
  await fix.click();
  await page.locator(".message.assistant").getByText("Corrected").waitFor();
  await card.waitFor({ state: "detached" });
  const sent = azure.requests.findLast(({ body }) => JSON.stringify(body).includes(BY_DEVELOPER))!;
  expect(JSON.stringify(sent.body)).toContain("Expected 2, received 2.0");

  // The user can also say what to do, and the expert learns that there is something new.
  opinions.talk = [by("bob", "Please round up", "06:00:00")];
  await check(6);
  await card.getByText("1 new comment").waitFor();
  const own = card.getByRole("textbox", { name: 'Another answer to "What should happen with pricer #1?"' });
  await own.fill("Bob is right");
  await own.press("Enter");
  await page.locator(".message.user").last().getByText("Bob is right").waitFor();
  await expect.poll(() => page.locator(".message.assistant").getByText("Corrected").count()).toBe(2);
  const asked = azure.requests.findLast(({ body }) => JSON.stringify(body).includes(BY_DEVELOPER))!;
  expect(JSON.stringify(asked.body)).toContain("new comments: 1");

  // Those who correct it themselves aren't asked again until there is something new.
  await card.getByRole("button", { name: "Close, I take care of it myself" }).click();
  await card.waitFor({ state: "detached" });
  await check(12);
  opinions.talk.push(by("bob", "And test it", "07:00:00"));
  await check(18);
  await card.getByText("1 new comment").waitFor();
});

test("the user has a pull request merged with one press", { tags: ["DEV-14"] }, async () => {
  const forge = await startFakeForge();
  const { opinions } = forge;
  await publishInProject(forge);

  // The card stands in the conversation in which the request was made.
  const card = page.getByRole("region", { name: "Merge" });
  await card.getByRole("heading", { name: "Merge pricer #1?" }).waitFor();
  await card.getByText("Round prices").waitFor();
  const look = card.getByRole("link", { name: "Look at it on GitHub first" });
  expect(await look.getAttribute("href")).toBe(forge.pullRequests[0]!.html_url);
  const later = card.getByRole("button", { name: /^Merge by squash once the checks have passed/ });
  expect(await later.textContent()).toContain("Recommended");
  await later.click();
  await page.getByText("pricer #1 will be merged as soon as its checks have passed.").waitFor();
  expect(await card.count()).toBe(0);
  await page.getByRole("button", { name: "Don't merge it" }).click();
  await later.waitFor();

  // What the user writes there goes to the expert, and the card comes back below the answer.
  const own = card.getByRole("textbox", { name: 'Another answer to "Merge pricer #1?"' });
  await own.fill("Is it tested?");
  await own.press("Enter");
  await page.locator(".message.user").last().getByText("Is it tested?").waitFor();
  await expect.poll(() => posts().count()).toBe(3);
  opinions.check_runs = [PASSED];
  opinions.forbids = "Not on a Sunday";
  await check(3);
  await card.getByText("All checks have passed.").waitFor();
  await settle();
  await send("What is a pear?");
  await settle();
  const lines = page.locator(".inquiry, .message.user");
  await expect.poll(async () => (await lines.allTextContents()).at(-1)).toBe("What is a pear?");

  await card.getByRole("button", { name: /^Merge by squash/ }).click();
  await card.getByText("Not on a Sunday").waitFor();
  expect(await look.textContent()).toContain("Recommended");
  const pane = page.getByRole("complementary", { name: "Threads, tasks and files" });
  await pane.getByText(/Pull request 1: .*Not on a Sunday/).waitFor();
  opinions.forbids = null;
  await page.getByRole("main").getByRole("link", { name: "Round", exact: true }).last().click();
  // Beside the conversation, the card stands only with the request.
  await pane.getByRole("region", { name: "Merge" }).waitFor();
  await expect.poll(() => card.count()).toBe(1);
  await card.getByRole("button", { name: /^Merge by squash/ }).click();
  await pane.getByRole("link", { name: "pricer #1 is merged" }).waitFor();
  await pane.getByRole("link", { name: "Back", exact: true }).click();
  await page.getByText("The app has merged pricer #1.").waitFor();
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
