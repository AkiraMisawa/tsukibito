import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatSummary, Expert } from "../shared/chat.ts";
import { fetchChats, fetchExperts } from "./api.ts";

const REFRESH_INTERVAL_MS = 2000;

export type Overview = { chats: ChatSummary[]; experts: Expert[] };

/** Conversations and experts. Reloads while the page is visible, to show progress everywhere. */
export function useOverview(onError: (error: unknown) => void) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const loaded = useRef("");

  const reload = useCallback(async () => {
    const [chats, experts] = await Promise.all([fetchChats(), fetchExperts()]);
    const found = { chats, experts };
    // Don't render again if nothing has changed.
    const text = JSON.stringify(found);
    if (text === loaded.current) return;
    loaded.current = text;
    setOverview(found);
  }, []);

  useEffect(() => {
    reload().catch(onError);
    const timer = setInterval(() => {
      // If this fails once, the next attempt will do.
      if (!document.hidden) reload().catch(() => {});
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  return { overview, reload };
}
