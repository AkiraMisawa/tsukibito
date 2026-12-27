import type { ChatSummary, ExpertRequest } from "../shared/chat.ts";
import type { Texts } from "../shared/locales/index.ts";
import { explain } from "../shared/problems.ts";
import { ask } from "./ApprovalCard.tsx";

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

/** How a request stands, in one sentence */
export function describeProgress(chat: ChatSummary, name: string, texts: Texts): string {
  const { request, questions } = chat;
  if (questions?.[0]) return texts.home.asks(name, ask(questions[0], texts));
  if (!request) return "";
  const { state, problem, approvals, conclusion = "" } = request;
  if (problem) return explain(texts, problem);
  if (state === "working") return texts.home.working(name);
  if (state === "queued") return texts.home.queued(name);
  if (state === "done") return conclusion;
  return approvals[0] ? texts.home.asks(name, ask(approvals[0], texts)) : texts.home.awaitsReply(name);
}
