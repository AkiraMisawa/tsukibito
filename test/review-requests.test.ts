import { expect, test } from "vitest";
import type { ChatSummary } from "../shared/chat.ts";
import type { ReviewRequests } from "../shared/reviews.ts";
import { ANSWERS, startFakeForge, type FakeForge } from "./fake-forge.ts";
import { addExpert } from "./folders.ts";
import { azure, changeSetting, FIRST, get, host, patch, post, restartWith, SECOND, settle } from "./harness.ts";

// What others ask the user to review.

const READ = { name: "read_pull_request", args: {} };
const DRAFT = { name: "draft_review", args: { ...ANSWERS, summary: "Fine.", comments: [] } };

/** A GitHub where someone has opened pull requests, and an expert who works with its repository */
async function openForge(...titles: string[]): Promise<FakeForge> {
  const forge = await startFakeForge();
  for (const title of titles) await propose(forge, title);
  addExpert("dev", "Developer", `repositories: [${forge.address}]\n`);
  return forge;
}

const propose = (forge: FakeForge, title: string) =>
  forge.propose(title, "", { "price.txt": `${title}\n` });

const look = () => get<ReviewRequests>("/api/review-requests");
const reviews = async () => (await get<ChatSummary[]>("/api/chats")).reverse();
const titles = async () => (await reviews()).map(({ title }) => title);

async function check(): Promise<void> {
  await (await host.agent).reviewRequests.check();
  await settle();
}

async function allow(automatic = true): Promise<void> {
  expect((await patch("/api/review-requests", { automatic })).status).toBe(204);
  await check();
}

async function review(text: string, model = FIRST): Promise<string> {
  const response = await post("/api/reviews", { text, model });
  await settle();
  return (await response.json()).id;
}

test("the app finds what waits for the user's review", { tags: ["REVIEW-6"] }, async () => {
  // Nobody works with a server yet that could be asked.
  expect(await look()).toEqual({ automatic: false, waiting: [], problems: [] });
  const forge = await openForge("Use digits", "Add a price", "Not for the user");
  Object.assign(forge.waiting, { personally: [1], asTeam: [2] });
  await restartWith({ words: ["Fine"], calls: [READ, DRAFT] });
  const about = { repository: "pricer", author: "ann", again: false };
  const [first, second] = forge.pullRequests.map(({ html_url }) => html_url);
  expect(await look()).toEqual({
    automatic: false,
    waiting: [
      { ...about, url: first, number: 1, title: "Use digits" },
      { ...about, url: second, number: 2, title: "Add a price" },
    ],
    problems: [],
  });
  expect(azure.requests).toHaveLength(0);

  // What the agent looks at waits in the list of reviews.
  const id = await review(first!);
  expect((await look()).waiting).toMatchObject([{ number: 2 }]);
  await post(`/api/reviews/${id}/send`, { decision: "comment" });
  expect((await look()).waiting).toMatchObject([{ number: 2 }]);
  forge.waiting.personally.push(1);
  expect((await look()).waiting).toMatchObject([{ number: 1, again: true }, { number: 2, again: false }]);

  // A server without a sign-in doesn't keep the others from answering.
  addExpert("else", "Someone else", "repositories: [https://a.invalid/acme/other.git]\n");
  const { waiting, problems } = await look();
  expect(waiting).toHaveLength(2);
  expect(problems).toEqual([
    { code: "review-requests-unreadable", detail: expect.stringContaining("https://a.invalid: ") },
  ]);
});

test("a pull request has one conversation", { tags: ["REVIEW-7"] }, async () => {
  const forge = await openForge("Use digits");
  const { html_url } = forge.pullRequests[0]!;
  await restartWith({ words: ["Fine"], calls: [READ, DRAFT] });
  const id = await review(html_url);
  await post(`/api/reviews/${id}/send`, { decision: "comment" });
  expect((await reviews())[0]!.request!.state).toBe("done");

  forge.opinions.talk = [{ user: { login: "ann" }, body: "Now with cents", created_at: "2026-12-27T01:00:00Z" }];
  await restartWith({ words: ["Better"], calls: [READ] });
  expect(await review(`${html_url}/files What about the cents?`, SECOND)).toBe(id);
  expect(JSON.stringify(azure.requests.at(-1))).toContain("Now with cents");
  const [chat, ...others] = await reviews();
  expect(others).toEqual([]);
  expect(chat!.request!.state).toBe("waiting");
});

test("the agent begins by itself with what is asked from then on", { tags: ["REVIEW-7", "REVIEW-8"] }, async () => {
  const forge = await openForge("Old", "For the team", "New");
  Object.assign(forge.waiting, { personally: [1], asTeam: [2] });
  await restartWith({ words: ["Fine"], calls: [READ, DRAFT] });
  await check();
  expect(await titles()).toEqual([]);
  await allow();
  expect(await look()).toMatchObject({ automatic: true, waiting: [{ number: 1 }, { number: 2 }] });
  expect(await titles()).toEqual([]);

  // Also after a restart
  await restartWith({ words: ["Fine"], calls: [READ, DRAFT] });
  forge.waiting.personally.push(3);
  await check();
  await check();
  const [chat, ...others] = await reviews();
  expect(others).toEqual([]);
  expect(chat).toMatchObject({ title: "New", request: { automatic: true, state: "waiting", unread: true } });
  expect((await look()).waiting).toMatchObject([{ number: 1 }, { number: 2 }]);
  const [usage] = await (await host.agent).usage.read(new Date().toISOString().slice(0, 7));
  expect(usage).toMatchObject({ chatId: chat!.id, automatic: true });

  // The author asks again after the user has sent the review.
  await post(`/api/reviews/${chat!.id}/send`, { decision: "comment" });
  await check();
  const before = azure.requests.length;
  forge.waiting.personally.push(3);
  await check();
  expect(azure.requests.length).toBeGreaterThan(before);
  expect(await titles()).toEqual(["New"]);

  await allow(false);
  await propose(forge, "Later");
  forge.waiting.personally.push(4);
  await check();
  expect(await titles()).toEqual(["New"]);
});

test("reviews that begin by themselves share a number of tokens per day", { tags: ["REVIEW-9"] }, async () => {
  const forge = await openForge("First", "Second", "Third");
  // Every reply counts 105 tokens.
  await restartWith({ words: ["Fine"], calls: Array.from({ length: 9 }, () => READ) }, { reviewTokensPerDay: 200 });
  await allow();
  forge.waiting.personally.push(1);
  await check();
  expect(azure.requests).toHaveLength(2);
  const problem = { code: "review-limit", detail: "200" };
  expect(await reviews()).toMatchObject([{ title: "First", request: { state: "waiting", problem } }]);

  // The next one has its turn when there are tokens again.
  forge.waiting.personally.push(2);
  await check();
  expect(await titles()).toEqual(["First"]);
  await changeSetting("reviewTokensPerDay", 100_000);
  await check();
  expect((await look()).problems).toEqual([]);
  expect(await titles()).toEqual(["First", "Second"]);

  // What comes while all automatic work is stopped is for the user to begin.
  await post("/api/triggers/pause", { paused: true });
  forge.waiting.personally.push(3);
  await check();
  await post("/api/triggers/pause", { paused: false });
  await check();
  expect(await titles()).toEqual(["First", "Second"]);
  expect((await look()).waiting).toMatchObject([{ number: 3 }]);
});

test("the page says why the agent hasn't begun by itself", { tags: ["REVIEW-6", "REVIEW-8"] }, async () => {
  const forge = await openForge("Use digits");
  await restartWith({ words: ["Fine"], calls: [READ, DRAFT] });
  await allow();
  forge.waiting.personally.push(1);
  const { base } = forge.pullRequests[0]!;
  Object.assign(forge.pullRequests[0]!, { base: undefined });
  await check();
  expect(await titles()).toEqual([]);
  const { waiting, problems } = await look();
  expect(waiting).toMatchObject([{ number: 1 }]);
  expect(problems).toMatchObject([{ code: "pull-request-unreadable" }]);

  // The next check tries again.
  Object.assign(forge.pullRequests[0]!, { base });
  await check();
  expect(await titles()).toEqual(["Use digits"]);
  expect((await look()).problems).toEqual([]);
});
