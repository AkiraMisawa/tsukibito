import { useSyncExternalStore } from "react";
import type { ProjectDraft } from "../shared/projects.ts";

const STORED = "project-draft";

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

/** A project that isn't created yet, with the conversation that is to move into it */
type Stored = { from: string | null; draft: ProjectDraft };

function load(): Stored | null {
  try {
    const stored = JSON.parse(localStorage.getItem(STORED) ?? "null") as Partial<Stored> | null;
    if (!stored?.draft || typeof stored.draft !== "object") return null;
    // A draft from an earlier version may lack what has been added since.
    return { from: stored.from ?? null, draft: { ...NOTHING, ...stored.draft } };
  } catch {
    return null;
  }
}

/** Lives outside of the page, so that it survives a visit to another one. localStorage keeps it beyond the page. */
let current = load();
const listeners = new Set<() => void>();

function set(next: Stored | null) {
  current = next;
  if (next) localStorage.setItem(STORED, JSON.stringify(next));
  else localStorage.removeItem(STORED);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The project that the user is about to create. There is one draft. One for another conversation is replaced.
 * @param from The conversation that moves into the project
 * @param initialName The name as long as the user has typed none
 */
export function useProjectDraft(from: string | undefined, initialName: string) {
  const stored = useSyncExternalStore(subscribe, () => current);
  const source = from ?? null;
  const read = (of: Stored | null) => (of?.from === source ? of.draft : { ...NOTHING, name: initialName });

  return {
    draft: read(stored),
    change: (part: Partial<ProjectDraft>) => set({ from: source, draft: { ...read(current), ...part } }),
    /** For a project that is created, and for one that the user gives up */
    clear: () => set(null),
  };
}
