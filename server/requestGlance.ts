import type { ChatSummary } from "../shared/chat.ts";
import { isOpen } from "../shared/chatState.ts";
import { localDay } from "../shared/days.ts";
import { shortId } from "../shared/requestId.ts";
import { currentStep } from "../shared/steps.ts";

/** What tsukibito gets without having asked. find_requests has the others */
const MAX_GLANCED = 12;
const MAX_LENGTH = { title: 60, standing: 100 };

/**
 * The requests that tsukibito can go on with, for a conversation that begins. `chats` are all of
 * them, newest first. What began by itself every day would hide the others once it has ended.
 */
export function glanceAtRequests(chats: ChatSummary[], project: string | undefined): string[] {
  const known = chats.filter(({ request, ...chat }) => {
    if (!request || request.helps || request.review || chat.project !== project) return false;
    return isOpen({ request, ...chat }) || !(request.trigger || request.tidied);
  });
  const listed = known.toSorted((a, b) => Number(isOpen(b)) - Number(isOpen(a))).slice(0, MAX_GLANCED);
  if (listed.length === 0) return [];
  const more = known.length > listed.length ? `, ${listed.length} of ${known.length}` : "";
  return [`Requests by now${more}: id | title | expert | state`, ...listed.map(describe)];
}

function describe({ id, title, updatedAt, request }: ChatSummary): string {
  const { expert, state, steps, conclusion } = request!;
  const day = localDay(new Date(updatedAt));
  const standing = state === "done" ? [`done ${day}`, conclusion] : [state, steps && currentStep(steps).name];
  const cells = [shortId(id), cut(title, MAX_LENGTH.title), expert ?? "you"];
  return [...cells, cut(standing.filter(Boolean).join(": "), MAX_LENGTH.standing)].join(" | ");
}

/** On one line, because both can come from any message */
function cut(text: string, length: number): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > length ? `${line.slice(0, length).toWellFormed()}…` : line;
}
