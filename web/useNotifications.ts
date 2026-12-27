import { useEffect, useRef } from "react";
import type { ChatSummary, ExpertRequest } from "../shared/chat.ts";
import { explain } from "../shared/problems.ts";
import { useTexts } from "./language.ts";
import { chatLink } from "./place.ts";
import { describePullRequest, describeReview } from "./requests.ts";

declare global {
  interface Window {
    /** What desktop/preload.cjs offers. Missing in the browser */
    desktop?: { show: () => void };
  }
}

const IN_PROGRESS = "in progress";

/**
 * Tells the user outside of the page when an expert has ended or has a question, unless the user is
 * looking at it. `openChats` are the conversations on the screen.
 */
export function useNotifications(
  chats: ChatSummary[] | undefined,
  openChats: (string | null)[],
): void {
  const texts = useTexts();
  /** Where each request stood, by conversation. null until the first list has arrived */
  const known = useRef<Map<string, string> | null>(null);

  useEffect(() => {
    if (!chats) return;
    const requests = chats.filter(({ request }) => request);
    const before = known.current;
    known.current = new Map(requests.map(({ id, request }) => [id, standOf(request!)]));
    if (!before || !("Notification" in window) || Notification.permission !== "granted") return;

    for (const { id, title, request } of requests) {
      const stand = standOf(request!);
      // What ended before the page knew it is news only if nobody has seen it.
      if (stand === IN_PROGRESS || stand === before.get(id)) continue;
      if (!before.has(id) && !request!.unread && !request!.approvals[0]) continue;
      const { state, problem, conclusion, askedBy } = request!;
      // tsukibito tells what came out of the requests that it made.
      const place = askedBy?.chatId ?? id;
      // The list may arrive only after the user has read the answer and moved on.
      const needy = request!.pullRequests.find(({ needsWork }) => needsWork);
      const seen = !request!.unread && !request!.approvals[0] && !needy;
      const open = openChats.includes(id) || openChats.includes(place);
      if (document.hasFocus() && (seen || open)) continue;

      const news = needy ? describePullRequest(needy, texts) : describeReview(request, texts);
      const detail = problem ? explain(texts, problem) : (news ?? conclusion);
      const body = [texts.states[state], detail].filter(Boolean).join(" · ");
      const notification = new Notification(title, { body, tag: id });
      notification.onclick = () => {
        window.focus();
        // The window of the desktop app may be hidden.
        window.desktop?.show();
        location.hash = chatLink(place);
        notification.close();
      };
    }
  }, [chats]);
}

/** Changes when there is something new to tell. */
function standOf({ state, approvals, pullRequests }: ExpertRequest): string {
  if (approvals[0]) return approvals[0].id;
  if (state === "working" || state === "queued") return IN_PROGRESS;
  const needy = pullRequests.filter(({ needsWork }) => needsWork);
  return needy.length > 0 ? JSON.stringify(needy) : "ended";
}
