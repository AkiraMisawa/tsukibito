import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import type { AppChanges, Step } from "../server/appDesk.ts";
import type { ChatSummary } from "../shared/chat.ts";
import type { ReviewView } from "../shared/reviews.ts";
import { ANSWERS, startFakeForge, type FakeForge } from "./fake-forge.ts";
import { addExpert, write } from "./folders.ts";
import {
  app,
  azure,
  FIRST,
  get,
  home,
  host,
  ORIGIN,
  patch,
  post,
  restartWith,
  settle,
  SHELL_TOOL,
  watchUntil,
} from "./harness.ts";

const BODY = "Prices with **two** digits";
const CHANGES = { "price.txt": "one\n2\nthree\nfour\n", "AGENTS.md": null };
const READ = { name: "read_pull_request", args: {} };

type Draft = { summary?: string; comments?: object[]; remove?: string[] };
const drafting = (args: Draft) => ({ name: "draft_review", args: { ...ANSWERS, ...args } });
const FOUND = {
  summary: "One question.",
  comments: [
    { file: "price.txt", line: 2, text: "Why a digit?" },
    { file: "price.txt", line: 4, first_line: 3, text: "Is four right?" },
    { file: "price.txt", line: 2, side: "old", text: "This was a word" },
  ],
};

/** Asks for a review and returns the conversation. */
async function ask(text: string): Promise<string> {
  const response = await post("/api/reviews", { text, model: FIRST });
  expect(response.status).toBe(201);
  return (await response.json()).id;
}

async function say(id: string, text = "Go on"): Promise<void> {
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  await settle();
}

const look = (id: string) => get<ReviewView>(`/api/reviews/${id}`);

const problemOf = async (response: Response) => (await response.json()).error;

/** A review with the drafts of the agent */
async function review(forge: FakeForge, calls: object[] = [READ, drafting(FOUND)]): Promise<string> {
  const { html_url } = forge.pullRequests.at(-1) ?? (await forge.propose("Use digits", BODY, CHANGES));
  await restartWith({ words: ["Two questions"], calls: calls as never });
  const id = await ask(`Please review ${html_url}/files`);
  await settle();
  return id;
}

test("the review agent looks at a pull request of someone else", { tags: ["REVIEW-1"] }, async () => {
  const forge = await startFakeForge();
  forge.opinions.comments = [
    { user: { login: "bob" }, body: "Typo", created_at: "2026-12-27T01:00:00Z", path: "price.txt", line: 2 },
  ];
  const { html_url } = await forge.propose("Use digits", BODY, CHANGES);
  addExpert("dev", "Developer");
  write("experts/dev/knowledge/index.md", "Prices have two digits\n");
  const servers = { mcpServers: { tickets: { type: "http", url: "https://tickets.invalid" } } };
  const calls = [
    READ,
    { name: SHELL_TOOL, args: { command: "git -C pricer-1 grep four", description: "Search" } },
    { name: "find_knowledge", args: { words: "digits" } },
  ];
  await restartWith({ words: ["Fine"], calls }, servers);
  const id = await ask(`Please review ${html_url}/files, above all the digits`);
  const state = await watchUntil(id, ({ running, messages, approvals }) => {
    return approvals.length > 0 || (!running && messages.at(-1)?.role === "assistant");
  });
  // Without a sandbox, the user answers for commands.
  for (const { id: question } of state.approvals) {
    await post(`/api/chats/${id}/approvals/${question}`, { decision: "once" });
  }
  await settle();

  const [chat] = await get<ChatSummary[]>("/api/chats");
  expect(chat).toMatchObject({
    title: "Use digits",
    request: { expert: null, state: "waiting", review: { repository: "pricer", number: 1, drafts: 0, sent: null } },
  });
  const [begin, read, command, knowledge] = azure.requests.map((request) => JSON.stringify(request));
  expect(begin).toContain("You are the review agent");
  expect(begin).toContain("above all the digits");
  expect(begin).not.toContain("tickets");
  for (const text of ["by ann", BODY, "bob, price.txt:2: Typo", "2-two", "2+2", "4+four", "## AGENTS.md (+0 -1)"]) {
    expect(read ?? "", text).toContain(text);
  }
  expect(command).toContain("price.txt:four");
  expect(knowledge).toContain("Prices have two digits");

  const [workspace] = readdirSync(join(home, "work"));
  const copy = join(home, "work", workspace!, "pricer-1");
  expect(readFileSync(join(copy, "price.txt"), "utf8")).toBe(CHANGES["price.txt"]);
  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE", headers: { origin: ORIGIN } });
  expect(readdirSync(join(home, "work"))).toEqual([]);
  expect((await app.request(`${ORIGIN}/api/reviews/${id}`)).status).toBe(404);
});

test("the review agent reads nothing that the settings open for experts", { tags: ["DEV-21"] }, async () => {
  const folder = mkdtempSync(join(homedir(), ".tsukibito-test-"));
  onTestFinished(() => rmSync(folder, { recursive: true }));
  const notes = join(folder, "notes.txt");
  writeFileSync(notes, "TOP SECRET");
  const forge = await startFakeForge();
  const { html_url } = await forge.propose("Use digits", BODY, CHANGES);
  const calls = [
    { name: "view", args: { path: notes } },
    { name: SHELL_TOOL, args: { command: `cat "${notes}"`, description: "Read" } },
  ];
  await restartWith({ words: ["Fine"], calls }, { sandbox: { homeFolder: "all", open: [folder] } });
  const id = await ask(html_url);
  const state = await watchUntil(id, ({ running, messages, approvals }) => {
    return approvals.length > 0 || (!running && messages.at(-1)?.role === "assistant");
  });
  // The command could only read it outside of the sandbox.
  for (const { id: question } of state.approvals) {
    await post(`/api/chats/${id}/approvals/${question}`, { decision: "deny" });
  }
  await settle();
  const last = JSON.stringify(azure.requests.at(-1)!.body);
  expect(last).toContain("can't be read");
  expect(last).not.toContain("TOP SECRET");
});

test("drafts stand on lines of the difference, and the user has the last word", { tags: ["REVIEW-2", "REVIEW-4"] }, async () => {
  const forge = await startFakeForge();
  const id = await review(forge);
  const { files, comments, summary, structure, checks, rules, ...about } = await look(id);
  expect(about).toEqual({
    ...{ url: forge.pullRequests[0]!.html_url, repository: "pricer", number: 1 },
    ...{ title: "Use digits", author: "ann", isOwn: false, sent: null },
  });
  expect(files!.map(({ path }) => path)).toEqual(["AGENTS.md", "price.txt"]);
  expect(summary).toBe("One question.");
  const place = { path: "price.txt", side: "new", start: null, sent: false };
  expect(comments).toEqual([
    { ...place, id: expect.any(String), line: 2, text: "Why a digit?" },
    { ...place, id: expect.any(String), line: 4, start: 3, text: "Is four right?" },
    { ...place, id: expect.any(String), line: 2, side: "old", text: "This was a word" },
  ]);

  // The user corrects one, deletes one and adds one.
  const [first, second, third] = comments.map((comment) => comment.id);
  const path = `/api/reviews/${id}`;
  await patch(`${path}/comments/${first}`, { text: "Why digits?" });
  await app.request(`${ORIGIN}${path}/comments/${second}`, { method: "DELETE", headers: { origin: ORIGIN } });
  const own = { path: "AGENTS.md", side: "old", line: 1, text: "Keep this file" };
  expect((await post(`${path}/comments`, own)).status).toBe(201);
  await patch(path, { summary: "Two questions." });
  const texts = async () => (await look(id)).comments.map(({ text }) => text);
  expect(await texts()).toEqual(["Why digits?", "This was a word", "Keep this file"]);

  // After a restart, the agent sees what the user has written, and only takes back what it is told.
  await restartWith({ words: ["Done"], calls: [drafting({}), drafting({ remove: [third!] })] });
  await say(id, "Forget the word");
  const [, seen] = azure.requests.map((request) => JSON.stringify(request));
  for (const text of ["Two questions.", "Why digits?", "price.txt:2", "Keep this file"]) {
    expect(seen).toContain(text);
  }
  expect(await texts()).toEqual(["Why digits?", "Keep this file"]);
  expect((await look(id)).summary).toBe("Two questions.");
  expect((await look(id)).files).toHaveLength(2);
});

test("drafts can be corrected by talk", { tags: ["OP-8", "REVIEW-2"] }, async () => {
  const forge = await startFakeForge();
  const id = await review(forge);
  const { appDesk } = await host.agent;
  const asked: object[] = [];
  const confirm = async ({ actions }: AppChanges) => {
    asked.push(...actions);
    return true;
  };
  const steps: Step[] = [
    { do: "more", to: "PATCH /api/reviews/digits/comments/why a digit", value: '{"text":"Why digits?"}' },
    { do: "more", to: "DELETE /api/reviews/digits/comments/four" },
  ];
  await appDesk.take(steps, { project: undefined, model: FIRST }, confirm);
  const [{ title }] = await get<[ChatSummary]>("/api/chats");
  expect(asked).toEqual([
    { action: "change_comment", about: [title, "Why a digit?"], given: { text: "Why digits?" } },
    { action: "remove_comment", about: [title, "Is four right?"], given: {} },
  ]);
  expect((await look(id)).comments.map(({ text }) => text)).toEqual(["Why digits?", "This was a word"]);
});

test("a comment can only stand where GitHub takes it", { tags: ["REVIEW-2"] }, async () => {
  const forge = await startFakeForge();
  const lines = Array.from({ length: 30 }, (_, index) => `${index + 1}`);
  await forge.commit({ "long.txt": `${lines.join("\n")}\n` });
  await forge.propose("Change two lines", "", {
    "long.txt": `${lines.with(1, "two").with(19, "twenty").join("\n")}\n`,
  });
  const on = (place: object) => ({ comments: [FOUND.comments[0]!, { text: "?", ...place }] });
  const id = await review(forge, [
    drafting(on({ file: "long.txt", line: 2 })),
    READ,
    drafting(on({ file: "price.txt", line: 1 })),
    drafting({ comments: [{ file: "long.txt", line: 10, text: "?" }] }),
    drafting({ comments: [{ file: "long.txt", line: 18, first_line: 4, text: "?" }] }),
    drafting({ remove: ["nothing"], summary: "Lost" }),
    drafting({ summary: "Good", comments: [{ file: "long.txt", line: 21, first_line: 20, text: "Both?" }] }),
  ]);
  const said = JSON.stringify(azure.requests.at(-1));
  for (const text of [
    "Call read_pull_request first",
    "price.txt is not among the changed files",
    "Line 10 of long.txt (new) can't get a comment, only lines in the difference. It has 1-5, 17-23",
    "Lines 4 to 18 of long.txt",
    "This comment is not a draft any more",
  ]) {
    expect(said).toContain(text);
  }
  const { summary, comments } = await look(id);
  expect(summary).toBe("Good");
  expect(comments).toMatchObject([{ path: "long.txt", start: 20, line: 21 }]);
});

test("the drafts go to GitHub together, once the user sends them", { tags: ["REVIEW-3", "REVIEW-5"] }, async () => {
  const forge = await startFakeForge();
  const id = await review(forge);
  const { html_url: url } = forge.pullRequests[0]!;
  expect(forge.sentReviews).toEqual([]);
  const send = (decision: string) => post(`/api/reviews/${id}/send`, { decision });
  await patch(`/api/reviews/${id}`, { summary: " " });
  expect(await problemOf(await send("request-changes"))).toEqual({ code: "review-without-summary" });
  await patch(`/api/reviews/${id}`, { summary: "Please look again." });
  const answers = await Promise.all([send("request-changes"), send("request-changes")]);
  expect(answers.map(({ status }) => status).sort()).toEqual([204, 409]);

  const { stdout: sha } = await forge.git("rev-parse", "refs/pull/1/head");
  expect(forge.sentReviews).toEqual([
    {
      ...{ commit_id: sha.toString().trim(), event: "REQUEST_CHANGES", body: "Please look again." },
      comments: [
        { path: "price.txt", line: 2, side: "RIGHT", body: "Why a digit?" },
        { path: "price.txt", line: 4, side: "RIGHT", body: "Is four right?", start_line: 3, start_side: "RIGHT" },
        { path: "price.txt", line: 2, side: "LEFT", body: "This was a word" },
      ],
    },
  ]);
  const [chat] = await get<ChatSummary[]>("/api/chats");
  expect(chat!.request).toMatchObject({ state: "done", review: { drafts: 0, sent: "request-changes" } });
  const { sent, summary, comments } = await look(id);
  expect(sent).toMatchObject({ url: `${url}#review-1`, decision: "request-changes" });
  expect(summary).toBe("");
  // What is on GitHub stays as it is.
  const change = await patch(`/api/reviews/${id}/comments/${comments[0]!.id}`, { text: "New" });
  expect(await problemOf(change)).toMatchObject({ code: "comment-not-found" });

  // The author has answered, so the user approves without another word.
  expect((await send("approve")).status).toBe(204);
  expect(forge.sentReviews.at(-1)).toMatchObject({ event: "APPROVE", body: "", comments: [] });
});

test("a comment whose line is gone doesn't go to GitHub", { tags: ["REVIEW-2", "REVIEW-3"] }, async () => {
  const forge = await startFakeForge();
  const id = await review(forge);
  const own = { path: "AGENTS.md", side: "old", line: 1, text: "Keep this file" };
  await post(`/api/reviews/${id}/comments`, own);
  // The author takes back the prices. What the app has downloaded stays until the agent looks again.
  await forge.propose("Use digits", BODY, { "AGENTS.md": "Keep it brief\n" });
  await forge.git("update-ref", "refs/pull/1/head", "refs/pull/2/head");
  expect((await look(id)).files).toHaveLength(2);
  await restartWith({ words: ["Done"], calls: [READ] });
  await say(id, "Look again");
  const { files, comments } = await look(id);
  expect(files!.map(({ path }) => path)).toEqual(["AGENTS.md"]);
  const lost = comments.slice(0, 3).map((comment) => comment.id);
  const [, seen] = azure.requests.map((request) => JSON.stringify(request));
  expect(seen).toContain(`no place any more for these drafts: ${lost.join(", ")}\\n`);

  const send = () => post(`/api/reviews/${id}/send`, { decision: "comment" });
  expect(await problemOf(await send())).toEqual({ code: "comment-misplaced", detail: "price.txt:2" });
  expect(forge.sentReviews).toEqual([]);
  for (const each of lost) {
    await app.request(`${ORIGIN}/api/reviews/${id}/comments/${each}`, { method: "DELETE", headers: { origin: ORIGIN } });
  }
  expect((await send()).status).toBe(204);
  expect(forge.sentReviews).toMatchObject([{ event: "COMMENT", comments: [{ path: "AGENTS.md", side: "LEFT" }] }]);
});

test("the user learns why GitHub refuses", { tags: ["REVIEW-1", "REVIEW-3"] }, async () => {
  const forge = await startFakeForge();
  const reading = async (text: string) => problemOf(await post("/api/reviews", { text, model: FIRST }));
  expect(await reading("Please review my code")).toEqual({ code: "no-pull-request" });
  const { origin } = new URL(forge.address);
  expect(await reading(`${origin}/acme/other/pull/1`)).toMatchObject({
    code: "pull-request-unreadable",
    detail: expect.stringContaining("answered 404"),
  });

  await forge.propose("Mine", "", CHANGES);
  forge.pullRequests[0]!.user.login = "me";
  const id = await review(forge);
  expect((await look(id)).isOwn).toBe(true);
  const problem = await problemOf(await post(`/api/reviews/${id}/send`, { decision: "approve" }));
  expect(problem).toMatchObject({
    code: "review-not-sent",
    detail: expect.stringContaining("Can not approve your own pull request"),
  });
  const { comments, summary, sent } = await look(id);
  expect(comments.map(({ sent }) => sent)).toEqual([false, false, false]);
  expect(summary).toBe("One question.");
  expect(sent).toBeNull();
});
