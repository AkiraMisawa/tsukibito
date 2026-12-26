import type { ChatSummary } from "../shared/chat.ts";
import type { Texts } from "../shared/locales/index.ts";
import { explain } from "../shared/problems.ts";
import { ask } from "./ApprovalCard.tsx";

const URGENCY = ["waiting", "working", "done"];

/** What needs the user comes first, then what is in progress. Otherwise keeps the order. */
export function byUrgency(chats: ChatSummary[]): ChatSummary[] {
  const rank = ({ request }: ChatSummary) => URGENCY.indexOf(request?.state ?? "done");
  return chats.toSorted((a, b) => rank(a) - rank(b));
}

/** Whether it needs the user, is in progress, or ended without the user having seen it */
export function isOpen({ request }: ChatSummary): boolean {
  return !!request && (request.state !== "done" || !!request.unread);
}

export function needsUser({ request }: ChatSummary): boolean {
  return request?.state === "waiting";
}

/** How a request stands, in one sentence */
export function describeProgress({ request }: ChatSummary, name: string, texts: Texts): string {
  if (!request) return "";
  const { state, problem, approvals, conclusion = "" } = request;
  if (problem) return explain(texts, problem);
  if (state === "working") return texts.home.working(name);
  if (state === "done") return conclusion;
  return approvals[0] ? texts.home.asks(name, ask(approvals[0], texts)) : texts.home.awaitsReply(name);
}
