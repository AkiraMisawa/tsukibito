import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatSummary, Expert } from "../shared/chat.ts";
import type { Triggers } from "../shared/triggers.ts";
import { fetchChats, fetchExperts, fetchTriggers } from "./api.ts";

const REFRESH_INTERVAL_MS = 2000;
/** Slower, but enough for notifications */
const HIDDEN_INTERVAL_MS = 15_000;

export type Overview = { chats: ChatSummary[]; experts: Expert[]; triggers: Triggers };

export const emptyOverview: Overview = {
  chats: [],
  experts: [],
  triggers: { paused: false, triggers: [] },
};

/** Conversations, experts and automatic work. Reloads to show progress everywhere. */
export function useOverview(onError: (error: unknown) => void) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const loaded = useRef("");
  const loadedAt = useRef(0);

  const reload = useCallback(async () => {
    loadedAt.current = Date.now();
    const [chats, experts, triggers] = await Promise.all([
      fetchChats(),
      fetchExperts(),
      fetchTriggers(),
    ]);
    const found = { chats, experts, triggers };
    // Don't render again if nothing has changed.
    const text = JSON.stringify(found);
    if (text === loaded.current) return;
    loaded.current = text;
    setOverview(found);
  }, []);

  useEffect(() => {
    reload().catch(onError);
    const timer = setInterval(() => {
      if (document.hidden && Date.now() - loadedAt.current < HIDDEN_INTERVAL_MS) return;
      // If this fails once, the next attempt will do.
      reload().catch(() => {});
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  return { overview, reload };
}
