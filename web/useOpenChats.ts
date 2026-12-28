import { useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import type { Project } from "../shared/projects.ts";
import type { Place } from "./place.ts";

/** The conversations on the screen. null if the conversation is a new one */
export type OpenChats = {
  talk: string | null;
  /** The request beside the conversation. Only projects show one there */
  request: string | null;
};

/**
 * Finds what to show. The address names one conversation, and the other half of the page of a
 * project keeps what it had. `started` is a new conversation that may not be in the list yet.
 */
export function useOpenChats(
  place: Place,
  project: Project | undefined,
  chats: ChatSummary[],
  started: string | undefined,
): OpenChats {
  /** The conversation that was shown last, by the id of the project */
  const [last, setLast] = useState<Record<string, string | null>>({});
  const named = place.kind === "chat" ? place.id : null;
  if (!project) return { talk: named, request: null };

  const talks = chats.filter((chat) => chat.project === project.id && !chat.request);
  const has = (id: string | null | undefined) =>
    !!id && (id === started || talks.some((talk) => talk.id === id));
  const before = last[project.id];
  const request = chats.find(({ id }) => id === named)?.request;
  const thread = chats.find(({ id }) => id === request?.helps)?.request ?? request;
  const asker = thread?.askedBy?.chatId;

  function findTalk(): string | null {
    if (named && !request) return named;
    if (has(asker)) return asker!;
    if (place.kind === "project" && place.view === "new") return null;
    if (has(before)) return before!;
    // Looking at the requests or the files doesn't end a conversation that has yet to begin.
    const stays = before === null && !(place.kind === "project" && place.view === "talk");
    return stays ? null : (talks[0]?.id ?? null);
  }

  const talk = findTalk();
  if (talk !== before) setLast({ ...last, [project.id]: talk });
  return { talk, request: request ? named : null };
}
