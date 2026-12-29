import type { ChatSummary, ExpertRequest } from "./chat.ts";

// How a conversation stands, for the lists on the screen and for the brief.

/** tsukibito's own conversations have a state only while it asks something. */
export function stateOf({ request, questions, inquiry }: ChatSummary): ExpertRequest["state"] | undefined {
  return request?.state ?? (questions || inquiry ? "waiting" : undefined);
}

/** Whether it needs the user, is in progress, or ended without the user having seen it */
export function isOpen(chat: ChatSummary): boolean {
  return (stateOf(chat) ?? "done") !== "done" || !!chat.request?.unread;
}

/** Those who help with a request are up to whoever is in charge of it. */
export function needsUser(chat: ChatSummary): boolean {
  return stateOf(chat) === "waiting" && !chat.request?.helps;
}
