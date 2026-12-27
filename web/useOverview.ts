import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatSummary, Expert } from "../shared/chat.ts";
import type { Project } from "../shared/projects.ts";
import type { Triggers } from "../shared/triggers.ts";
import { fetchChats, fetchExperts, fetchProjects, fetchTriggers } from "./api.ts";

const REFRESH_INTERVAL_MS = 2000;
/** Slower, but enough for notifications */
const HIDDEN_INTERVAL_MS = 15_000;

export type Overview = {
  chats: ChatSummary[];
  /** Without the conversations of archived projects, which are out of the way */
  current: ChatSummary[];
  experts: Expert[];
  projects: Project[];
  triggers: Triggers;
};

export const emptyOverview: Overview = {
  chats: [],
  current: [],
  experts: [],
  projects: [],
  triggers: { paused: false, triggers: [] },
};

/** Conversations, experts, projects and automatic work. Reloads to show progress everywhere. */
export function useOverview(onError: (error: unknown) => void) {
  const [overview, setOverview] = useState<Overview>();
  const loaded = useRef("");
  const loadedAt = useRef(0);

  const reload = useCallback(async () => {
    loadedAt.current = Date.now();
    const [chats, experts, projects, triggers] = await Promise.all([
      fetchChats(),
      fetchExperts(),
      fetchProjects(),
      fetchTriggers(),
    ]);
    const archived = projects.filter(({ state }) => state === "archived").map(({ id }) => id);
    const current = chats.filter(({ project }) => !project || !archived.includes(project));
    const found = { chats, current, experts, projects, triggers };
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
