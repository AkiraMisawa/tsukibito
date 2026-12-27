import type { Texts } from "./locales/index.ts";
import type { Problem } from "./problems.ts";

/** What must hold in code */
export type StandardDraft = {
  name: string;
  /** One sentence each. A review answers every one */
  items: string[];
  /** The addresses of the repositories that it is for. null stands for all */
  repositories: string[] | null;
};

export type Standard = StandardDraft & {
  id: string;
  /** Whose it is: the user's, the team's, or one that comes with the app */
  source: "own" | "shared" | "app";
  /** Whether an own one stands in for one of the team or the app */
  replaces: boolean;
  /** Why it can't be read */
  problem: Problem | null;
};

export type Standards = {
  standards: Standard[];
  /** The repositories that the app knows, to choose from */
  repositories: { name: string; address: string }[];
};

/** What comes with the app is in English for the model. The user sees it in their language. */
export function translate(text: string, from: Texts, to: Texts): string {
  const ids = Object.keys(from.standards.builtIn) as (keyof Texts["standards"]["builtIn"])[];
  for (const id of ids) {
    const { name, items } = from.standards.builtIn[id];
    if (text === name) return to.standards.builtIn[id].name;
    const index = items.indexOf(text);
    if (index >= 0) return to.standards.builtIn[id].items[index]!;
  }
  return text;
}
