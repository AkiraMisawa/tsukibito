import { useSyncExternalStore } from "react";
import type { ProjectDraft } from "../shared/projects.ts";

const STORED = "project-drafts";

/** The place of the form that isn't opened from a conversation. No conversation has an empty id. */
const WITHOUT_CONVERSATION = "";

const NOTHING: ProjectDraft = {
  name: "",
  goal: "",
  instructions: "",
  experts: [],
  repositories: [],
  folders: [],
  model: null,
  effort: null,
  managerModel: null,
  managerEffort: null,
  notify: true,
  notifyManager: true,
  notifyRequests: "all",
  resumeAfterLimit: true,
};

/** The projects that aren't created yet, by the conversation that is to move into them */
type Drafts = Record<string, ProjectDraft>;

function load(): Drafts {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORED) ?? "{}");
    if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return {};
    // A draft from an earlier version may lack what has been added since.
    return Object.fromEntries(
      Object.entries(stored)
        .filter(([, draft]) => typeof draft === "object" && draft !== null)
        .map(([place, draft]) => [place, { ...NOTHING, ...draft }]),
    );
  } catch {
    return {};
  }
}

/** Lives outside of the page, so that it survives a visit to another one. localStorage keeps it beyond the page. */
let current = load();
const listeners = new Set<() => void>();

function set(next: Drafts) {
  current = next;
  if (Object.keys(next).length > 0) localStorage.setItem(STORED, JSON.stringify(next));
  else localStorage.removeItem(STORED);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The project that the user is about to create. Each conversation that could move into one has its own draft,
 * and so has the form without a conversation. A form changes and clears only its own.
 * @param from The conversation that moves into the project
 * @param initialName The name as long as the user has typed none
 */
export function useProjectDraft(from: string | undefined, initialName: string) {
  const place = from ?? WITHOUT_CONVERSATION;
  const drafts = useSyncExternalStore(subscribe, () => current);
  const read = (all: Drafts) => all[place] ?? { ...NOTHING, name: initialName };

  return {
    draft: read(drafts),
    change: (part: Partial<ProjectDraft>) => set({ ...current, [place]: { ...read(current), ...part } }),
    /** For a project that is created, and for one that the user gives up */
    clear: () => {
      const { [place]: _, ...others } = current;
      set(others);
    },
  };
}
