import { useEffect, useRef } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import type { Project } from "../shared/projects.ts";
import { useTexts } from "./language.ts";
import { describeNews, newsOf, wantsNews, type News } from "./news.ts";
import { chatLink, homeLink } from "./place.ts";
import { needsLook } from "./requests.ts";

/**
 * Tells the user outside of the page when somebody has ended or has a question, unless the user is
 * looking at it. `chats` isn't set until the first list has arrived. `openChats` are the
 * conversations on the screen.
 */
export function useNotifications(
  chats: ChatSummary[] | undefined,
  projects: Project[],
  openChats: (string | null)[],
): void {
  const texts = useTexts();
  /** By conversation. null until the first list has arrived */
  const known = useRef<Map<string, News> | null>(null);

  useEffect(() => {
    if (!chats) return;
    const before = known.current;
    known.current = new Map(chats.map((chat) => [chat.id, newsOf(chat)]));
    if (!before || !("Notification" in window) || Notification.permission !== "granted") return;

    /** What was asked in the ongoing conversation is answered where it is now. */
    const isPart = (id: string | null) => chats.some((chat) => chat.id === id && chat.part);

    for (const chat of chats) {
      const { id, title, request } = chat;
      const { question, end } = known.current.get(id)!;
      const last = before.get(id);
      const isNew = question ? question !== last?.question : !!end && end !== last?.end;
      if (!isNew || !wantsNews(chat, projects.find(({ id }) => id === chat.project))) continue;
      const isRead = request && !request.unread && !question;
      // What ended before the page knew it is news only if nobody has seen it.
      if (!last && isRead) continue;
      // tsukibito tells what came out of the requests that it made.
      const place = request?.askedBy?.chatId ?? id;
      const isOngoing = isPart(place);
      // The list may arrive only after the user has read the answer and moved on.
      const seen = isRead && !request.pullRequests.some(needsLook);
      const open = openChats.includes(id) || openChats.includes(place) || (isOngoing && openChats.some(isPart));
      if (document.hasFocus() && (seen || open)) continue;

      const notification = new Notification(title, { body: describeNews(chat, texts), tag: id });
      notification.onclick = () => {
        window.focus();
        // The window of the desktop app may be hidden.
        window.desktop?.show();
        location.hash = isOngoing ? homeLink : chatLink(place);
        notification.close();
      };
    }
  }, [chats]);
}
