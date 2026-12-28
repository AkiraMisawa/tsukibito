import type { ChatSummary, ExpertRequest } from "../shared/chat.ts";
import type { Texts } from "../shared/locales/index.ts";
import { explain } from "../shared/problems.ts";
import type { Project } from "../shared/projects.ts";
import type { PullRequest } from "../shared/pullRequests.ts";
import { ask } from "./ApprovalCard.tsx";
import { describeStanding } from "./PullRequestLine.tsx";

const URGENCY = ["waiting", "working", "queued", "done"];

/** tsukibito's own conversations have a state only while it asks something. */
export function stateOf({ request, questions }: ChatSummary): ExpertRequest["state"] | undefined {
  return request?.state ?? (questions && "waiting");
}

/** What needs the user comes first, then what is in progress. Otherwise keeps the order. */
export function byUrgency(chats: ChatSummary[]): ChatSummary[] {
  const rank = (chat: ChatSummary) => URGENCY.indexOf(stateOf(chat) ?? "done");
  return chats.toSorted((a, b) => rank(a) - rank(b));
}

/** Whether it needs the user, is in progress, or ended without the user having seen it */
export function isOpen(chat: ChatSummary): boolean {
  return (stateOf(chat) ?? "done") !== "done" || !!chat.request?.unread;
}

export function needsUser(chat: ChatSummary): boolean {
  return stateOf(chat) === "waiting";
}

/** Why a request hasn't begun yet, or doesn't go on. `limited` means that a usage limit holds it back. */
export function describeWait(
  name: string,
  project: Project | undefined,
  limited: boolean,
  { home }: Texts,
): string {
  if (project && project.state !== "active") return home.paused(name);
  return limited ? home.limited(name) : home.queued(name);
}

/** How a request stands, in one sentence */
export function describeProgress(
  chat: ChatSummary,
  name: string,
  projects: Project[],
  texts: Texts,
): string {
  const { request, questions } = chat;
  if (questions?.[0]) return texts.home.asks(name, ask(questions[0], texts));
  if (!request) return "";
  const { state, problem, approvals, pullRequests, conclusion = "" } = request;
  if (problem) return explain(texts, problem);
  const review = describeReview(request, texts);
  if (state === "working") return texts.home.working(name);
  if (state === "queued") {
    const project = projects.find(({ id }) => id === chat.project);
    return describeWait(name, project, chat.resumesAt !== undefined, texts);
  }
  if (state === "done") return review ?? conclusion;
  if (approvals[0]) return texts.home.asks(name, ask(approvals[0], texts));
  if (review) return review;
  const needy = pullRequests.find(({ needsWork }) => needsWork);
  return needy ? describePullRequest(needy, texts) : texts.home.awaitsReply(name);
}

/** What came out of a review so far. undefined if there is nothing yet, or if it isn't a review */
export function describeReview(request: ExpertRequest | undefined, { review: texts }: Texts): string | undefined {
  if (!request?.review || request.state === "working" || request.state === "queued") return undefined;
  const { drafts, sent } = request.review;
  return sent && drafts === 0 ? texts.sent[sent] : texts.ready(drafts);
}

/** A pull request and how it stands, in one line */
export function describePullRequest(pullRequest: PullRequest, texts: Texts): string {
  return `${texts.pullRequest.name(pullRequest.number)}: ${describeStanding(pullRequest, texts)}`;
}
