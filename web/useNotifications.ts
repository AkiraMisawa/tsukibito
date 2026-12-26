import { useEffect, useRef } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import { explain } from "../shared/problems.ts";
import { useTexts } from "./language.ts";
import { chatLink } from "./place.ts";

declare global {
  interface Window {
    /** What desktop/preload.cjs offers. Missing in the browser */
    desktop?: { show: () => void };
  }
}

/** Tells the user outside of the page when automatic work has ended or has a question. */
export function useNotifications(chats: ChatSummary[] | undefined): void {
  const texts = useTexts();
  /** What the user has been told, by conversation. null until the first list has arrived */
  const told = useRef<Map<string, string> | null>(null);

  useEffect(() => {
    if (!chats) return;
    const news = new Map(
      chats.flatMap(({ id, request }) => {
        if (!request?.trigger) return [];
        if (request.approvals[0]) return [[id, request.approvals[0].id]];
        return request.unread ? [[id, "ended"]] : [];
      }),
    );
    const before = told.current;
    told.current = news;
    if (!before || !("Notification" in window) || Notification.permission !== "granted") return;

    for (const { id, title, request } of chats) {
      if (!news.has(id) || news.get(id) === before.get(id)) continue;
      const { state, problem, conclusion } = request!;
      const detail = problem ? explain(texts, problem) : conclusion;
      const body = [texts.states[state], detail].filter(Boolean).join(" · ");
      const notification = new Notification(title, { body, tag: id });
      notification.onclick = () => {
        window.focus();
        // The window of the desktop app may be hidden.
        window.desktop?.show();
        location.hash = chatLink(id);
        notification.close();
      };
    }
  }, [chats]);
}
