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

/** The requests without their parts. What the parts have made stands with them. */
export function threadsOf(chats: ChatSummary[]): (ChatSummary & { request: ExpertRequest })[] {
  const byId = new Map(chats.map(({ id, request }) => [id, request]));
  return chats.flatMap(({ request, ...chat }) => {
    if (!request || request.helps) return [];
    const parts = request.parts?.flatMap(({ id }) => byId.get(id)?.pullRequests ?? []) ?? [];
    return { ...chat, request: { ...request, pullRequests: [...request.pullRequests, ...parts] } };
  });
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
