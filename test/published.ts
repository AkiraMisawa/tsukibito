import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { keepEvidence } from "../server/evidence.ts";
import type { ChatSummary, ExpertRequest, Question } from "../shared/chat.ts";
import { standingOf } from "../shared/conditions.ts";
import type { PullRequest } from "../shared/pullRequests.ts";
import { CLOCK_LAG_MS } from "./conditions.ts";
import type { Call } from "./fake-azure.ts";
import { ANSWERS, copies, type FakeForge } from "./fake-forge.ts";
import { addExpert } from "./folders.ts";
import { createChat, FIRST, get, host, post, restartWith, watchUntil } from "./harness.ts";

// A pull request that an expert has opened, and what others say about it.

const MINUTE = 60_000;

const CHECK = { id: 7, name: "test", status: "completed", app: { slug: "github-actions" } };
export const FAILED = { ...CHECK, conclusion: "failure", output: { title: "2 tests failed", summary: null } };
export const PASSED = { ...CHECK, id: 8, name: "lint", conclusion: "success", output: null };
export const LOG = [
  "2026-12-27T01:02:03.0000000Z \u001b[31mExpected 2, received 2.0\u001b[0m",
  "2026-12-27T01:02:04.0000000Z ##[error]Process completed with exit code 1.",
  "2026-12-27T01:02:05.0000000Z Cleaning up",
].join("\n");

/** A comment of someone who doesn't work on the repository */
export const by = (login: string, body: string, time: string) => ({
  user: { login, type: "User" },
  author_association: "NONE",
  body,
  created_at: `2026-12-27T${time}Z`,
});

/** One of someone who does */
export const byTeam = (login: string, body: string, time: string) => ({
  ...by(login, body, time),
  author_association: "COLLABORATOR",
});

/** What `publish` tells the expert to do. */
export const propose = (change: { title: string; description: string; branch: string; not_verified?: string }) => ({
  name: "propose_change",
  args: { repository: "pricer", ...ANSWERS, ...change },
});

/** What has to hold for a change of `verifyChange` */
export const RIGHT = "The prices are right";

/** An expert names it, and shows with these commands that it holds. */
export const NAME_RIGHT: Call = { name: "name_conditions", args: { conditions: [{ what: RIGHT, how: "the tests", from: "you" }] } };
export const showRight = (...commands: string[]): Call => ({
  name: "verify_condition",
  args: { condition: RIGHT, holds: true, said: "The tests pass", commands },
});

/** How the conditions stood when the user was asked about a change */
export const standingsOf = (question: Question | undefined) =>
  question?.kind === "change" ? question.verification.conditions.map(standingOf) : null;

/** As if an expert had just verified its change with its tests, so that nothing speaks against it. */
export async function verifyChange(id: string, copy = copies()[0]!): Promise<void> {
  const agent = await host.agent;
  // The tests end after the files were written, also by the clock.
  await sleep(CLOCK_LAG_MS);
  agent.testRuns.note(id, { command: `cd "${copy}" && npm test`, exitCode: 0, seconds: 2, output: "2 passed" });
  agent.conditions.name(id, [{ what: RIGHT, how: "the tests", from: { expert: "dev" } }]);
  const evidence = await keepEvidence(agent, id, { holds: true, said: "2 passed", commands: ["npm test"], pictures: [] });
  agent.conditions.addEvidence(id, agent.conditions.find(id, RIGHT).id, evidence);
}

/** Has an expert open a pull request, and returns the conversation. */
export async function publish(forge: FakeForge): Promise<string> {
  addDeveloper(forge);
  await restartWith({ words: ["ok"], calls: [{ name: "open_repository", args: { repository: "pricer" } }] });
  const id = await createChat({ expert: "dev" });
  await say(id);
  await openPullRequest(id);
  return id;
}

export function addDeveloper({ address }: FakeForge): void {
  addExpert("dev", "Developer", `repositories: [${address}]\n`);
}

/** Has an expert with a copy of the repository open a pull request. */
export async function openPullRequest(id: string): Promise<void> {
  writeFileSync(join(copies()[0]!, "price.txt"), "1\n");
  const change = { title: "Round prices", description: "Not rounded", branch: "round" };
  await restartWith({ words: ["Published"], calls: [propose(change)] });
  await say(id);
  // The app looks at it at once. That look mustn't find a part of what a test does next.
  await check();
}

/** Writes something to an expert, and allows whatever it asks, but for a change that the user declines. */
export async function say(id: string, text = "Go", change: "once" | "deny" = "once"): Promise<void> {
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  await allowAll(id, change);
}

/** Allows whatever an expert asks until it has replied. Without a sandbox, as on Windows, it also asks about each command. */
export async function allowAll(id: string, change: "once" | "deny" = "once"): Promise<void> {
  for (;;) {
    const { approvals } = await watchUntil(
      id,
      (s) => s.approvals.length > 0 || (!s.running && s.messages.at(-1)?.role === "assistant"),
    );
    if (!approvals[0]) return;
    const decision = approvals[0].kind === "change" ? change : "once";
    await post(`/api/chats/${id}/approvals/${approvals[0].id}`, { decision });
    await watchUntil(id, (s) => !s.approvals.some((one) => one.id === approvals[0]!.id));
  }
}

/** Looks at the pull requests as if so many minutes had passed. */
export async function check(minutes = 0): Promise<void> {
  await (await host.agent).pullRequests.check(Date.now() + minutes * MINUTE);
}

export async function requestOf(id: string): Promise<ExpertRequest> {
  const chats = await get<ChatSummary[]>("/api/chats");
  return chats.find((chat) => chat.id === id)!.request!;
}

export async function standing(id: string): Promise<{ state: string; pullRequest: PullRequest }> {
  const { state, pullRequests } = await requestOf(id);
  return { state, pullRequest: pullRequests[0]! };
}
