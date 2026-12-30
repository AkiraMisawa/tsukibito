import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChatSummary, Expert } from "../shared/chat.ts";
import type { Checkup } from "../shared/checkups.ts";
import type { Improvement } from "../shared/improvements.ts";
import type { Project } from "../shared/projects.ts";
import type { TaskView } from "../shared/tasks.ts";
import type { Triggers } from "../shared/triggers.ts";
import {
  fetchChats,
  fetchCheckups,
  fetchExperts,
  fetchImprovements,
  fetchProjects,
  fetchTasks,
  fetchTriggers,
} from "./api.ts";
import { useLanguage } from "./language.ts";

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
  /** null until they are loaded */
  tasks: TaskView | null;
  /** What tsukibito proposes to have improved in the app */
  improvements: Improvement[];
  checkups: Checkup[];
};

export const emptyOverview: Overview = {
  chats: [],
  current: [],
  experts: [],
  projects: [],
  triggers: { paused: false, triggers: [] },
  tasks: null,
  improvements: [],
  checkups: [],
};

/** Conversations, experts, projects, automatic work and tasks. Reloads to show progress everywhere. */
export function useOverview(onError: (error: unknown) => void) {
  const [overview, setOverview] = useState<Overview>();
  const language = useLanguage();
  const loaded = useRef("");
  /** How often loading has begun, and which of these times the screen shows */
  const begun = useRef(0);
  const shown = useRef(0);
  const loadedAt = useRef(0);

  const reload = useCallback(async () => {
    loadedAt.current = Date.now();
    const turn = ++begun.current;
    const [chats, experts, projects, triggers, tasks, improvements, checkups] = await Promise.all([
      fetchChats(),
      fetchExperts(),
      fetchProjects(),
      fetchTriggers(),
      fetchTasks(),
      fetchImprovements(),
      fetchCheckups(),
    ]);
    // What comes late must not take the place of something newer.
    if (turn < shown.current) return;
    shown.current = turn;
    const archived = projects.filter(({ state }) => state === "archived").map(({ id }) => id);
    const current = chats.filter(({ project }) => !project || !archived.includes(project));
    const found = { chats, current, experts, projects, triggers, tasks, improvements, checkups };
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

  const translated = useMemo(() => overview && inLanguage(overview, language), [overview, language]);
  return { overview: translated, reload };
}

/** With the experts as their EXPERT.md calls them in this language */
function inLanguage(overview: Overview, language: string): Overview {
  const experts = overview.experts.map((expert) => ({ ...expert, ...expert.translations[language] }));
  return { ...overview, experts };
}
