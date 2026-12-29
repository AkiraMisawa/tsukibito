import type { Activity, Approval, ChatSummary, ExpertRequest } from "../shared/chat.ts";
import type { Texts } from "../shared/locales/index.ts";
import { explain } from "../shared/problems.ts";
import { nameOf, type Project, type ProjectFile } from "../shared/projects.ts";
import type { PullRequest } from "../shared/pullRequests.ts";
import { currentStep } from "../shared/steps.ts";
import { ask } from "./ApprovalCard.tsx";
import { describeStanding } from "./Made.tsx";

const URGENCY = ["waiting", "working", "queued", "done"];

/** tsukibito's own conversations have a state only while it asks something. */
export function stateOf({ request, questions, inquiry }: ChatSummary): ExpertRequest["state"] | undefined {
  return request?.state ?? (questions || inquiry ? "waiting" : undefined);
}

/** The first thing that the user has to decide on a card */
export function firstQuestion({ inquiry }: ChatSummary): string | undefined {
  return inquiry?.questions[0]?.question;
}

/** The results that a thread has made, with those of everybody who helps */
export function madeIn({ id, request }: ChatSummary, files: ProjectFile[]): ProjectFile[] {
  const ids = [id, ...(request?.parts ?? []).map((part) => part.id)];
  return files.filter(({ kind, chatId }) => kind === "files" && chatId !== undefined && ids.includes(chatId));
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

/** Those who help with a request are up to whoever is in charge of it. */
export function needsUser(chat: ChatSummary): boolean {
  return stateOf(chat) === "waiting" && !chat.request?.helps;
}

/** Whether the user can call it done. While someone works on it, that is up to them. */
export function canFinish({ state, since, waitsForParts }: ExpertRequest): boolean {
  return state === "waiting" && !since && !waitsForParts;
}

/** What whoever works on a request needs a permission for, and those who help */
export function approvalsOf({ approvals, parts = [] }: ExpertRequest): Approval[] {
  return [...approvals, ...parts.flatMap(({ approvals }) => approvals)];
}

/** The requests without their parts. What the parts have made stands with them. */
export function threadsOf(chats: ChatSummary[]): (ChatSummary & { request: ExpertRequest })[] {
  const byId = new Map(chats.map(({ id, request }) => [id, request]));
  return chats.flatMap(({ request, ...chat }) => {
    if (!request || request.helps) return [];
    const parts = request.parts?.flatMap(({ id }) => byId.get(id)?.pullRequests ?? []) ?? [];
    return { ...chat, request: { ...request, pullRequests: [...request.pullRequests, ...parts] } };
  });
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
  if (request?.problem) return explain(texts, request.problem);
  const question = firstQuestion(chat);
  if (question) return texts.home.asks(name, question);
  if (!request) return "";
  const { state, pullRequests, steps, conclusion = "" } = request;
  const review = describeReview(request, texts);
  if (state === "working") {
    if (!steps) return texts.home.working(name);
    const { name: step, number, count } = currentStep(steps);
    return texts.home.workingAt(name, step, number, count);
  }
  if (state === "queued") {
    const project = projects.find(({ id }) => id === chat.project);
    return describeWait(name, project, chat.resumesAt !== undefined, texts);
  }
  if (state === "done") return review ?? conclusion;
  const [approval] = approvalsOf(request);
  if (approval) return texts.home.asks(name, ask(approval, texts));
  if (review) return review;
  const needy = pullRequests.find(needsLook);
  return needy ? describePullRequest(needy, texts) : texts.home.awaitsReply(name);
}

/** The parts of the list of a project, in the order of what matters most to the user */
export const GROUPS = ["waiting", "look", "working", "queued", "done", "tidied"] as const;
export type Group = (typeof GROUPS)[number];

/** A result that nobody has opened and a pull request that is open are for the user to look at. */
export function groupOf({ state, tidied, unopened, pullRequests }: ExpertRequest): Group {
  if (state !== "done") return state;
  if (tidied) return "tidied";
  return unopened || pullRequests.some(({ state }) => state === "open") ? "look" : "done";
}

/** The same as `describeProgress`, but in words that go after a name, and with what the expert does */
export function describeStep(chat: ChatSummary, project: Project | undefined, texts: Texts): string {
  const request = chat.request!;
  const { state, problem, pullRequests, activity, steps, stopped, conclusion, gist = "" } = request;
  const { list } = texts.project;
  if (problem) return explain(texts, problem);
  const [approval] = approvalsOf(request);
  if (approval) return ask(approval, texts);
  const question = firstQuestion(chat);
  if (question) return question;
  if (state === "working") {
    if (!steps) return gist || describeActivity(activity, texts);
    const { name, number, count } = currentStep(steps);
    return list.step(name, number, count);
  }
  if (state === "queued") {
    if (project && project.state !== "active") return list.paused;
    return chat.resumesAt ? list.limited : list.queued;
  }
  const review = describeReview(request, texts);
  if (review) return review;
  const refused = refusedMerge(request);
  if (refused) return describePullRequest(refused, texts);
  // What a pull request needs stands beside its number.
  if (state === "done" || pullRequests.some(({ needsWork }) => needsWork)) return conclusion || gist;
  return stopped ? list.stopped : gist || list.awaitsReply;
}

export function describeActivity(activity: Activity | null | undefined, texts: Texts): string {
  if (!activity) return texts.working;
  const { tool, server, file } = activity;
  if (server) return texts.running(`${server} / ${tool}`);
  if (file) return texts.writing(nameOf(file.replaceAll("\\", "/")));
  return texts.activities[tool] ?? texts.running(tool);
}

/** What came out of a review so far. undefined if there is nothing yet, or if it isn't a review */
export function describeReview(request: ExpertRequest | undefined, { review: texts }: Texts): string | undefined {
  if (!request?.review || request.state === "working" || request.state === "queued") return undefined;
  const { drafts, sent } = request.review;
  return sent && drafts === 0 ? texts.sent[sent] : texts.ready(drafts);
}

/** A pull request and how it stands, in one line */
export function describePullRequest(pullRequest: PullRequest, texts: Texts): string {
  const { number, needsWork, merge } = pullRequest;
  const news = !needsWork && merge.problem ? explain(texts, merge.problem) : describeStanding(pullRequest, texts);
  return `${texts.pullRequest.name(number)}: ${news}`;
}

/** The pull request that the app was to merge and didn't */
export function refusedMerge({ pullRequests }: ExpertRequest): PullRequest | undefined {
  return pullRequests.find(({ needsWork, merge }) => !needsWork && merge.problem);
}

/** Whether the user has to know what has come of it */
export function needsLook({ needsWork, merge }: PullRequest): boolean {
  return needsWork || merge.problem !== null;
}
