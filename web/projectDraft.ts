/** What the page that creates a project holds, as the user sees it in its fields */
export type Typed = {
  name: string;
  goal: string;
  instructions: string;
  /** One address per line, as typed */
  repositories: string;
  /** Ids of the chosen experts */
  experts: string[];
};

export const EMPTY: Typed = { name: "", goal: "", instructions: "", repositories: "", experts: [] };

/** Where the browser keeps it. A conversation that moves into the project has a place of its own. */
const stored = (from?: string) => `new-project${from ? `/${from}` : ""}`;

const isTyped = (value: unknown): value is Typed => {
  if (typeof value !== "object" || value === null) return false;
  const { name, goal, instructions, repositories, experts } = value as Record<string, unknown>;
  return (
    [name, goal, instructions, repositories].every((text) => typeof text === "string") &&
    Array.isArray(experts) &&
    experts.every((expert) => typeof expert === "string")
  );
};

/** What was typed before and not used, if the browser still has it. */
export function readTyped(from?: string): Typed | null {
  const text = localStorage.getItem(stored(from));
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return isTyped(value) ? value : null;
  } catch {
    // What can't be read is as good as nothing.
    return null;
  }
}

/** Keeps what is typed, or nothing for `null`. */
export function keepTyped(from: string | undefined, typed: Typed | null): void {
  if (typed) localStorage.setItem(stored(from), JSON.stringify(typed));
  else localStorage.removeItem(stored(from));
}
