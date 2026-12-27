import { useReducer } from "react";

type Draft = { text: string; files: File[] };

/** What isn't sent yet, by the place where it was typed. It lasts as long as the page. */
const drafts = new Map<string, Draft>();

/** A message that stays while the user looks at something else */
export function useDraft(place: string, initialText: string) {
  const [, render] = useReducer((count: number) => count + 1, 0);
  // What has changed since the last render counts, too.
  const read = () => drafts.get(place) ?? { text: initialText, files: [] };

  function change(update: (draft: Draft) => Partial<Draft>) {
    const draft = read();
    drafts.set(place, { ...draft, ...update(draft) });
    render();
  }

  /** Keeps only what was added after this was sent. */
  function drop({ text, files }: Draft) {
    const now = read();
    const rest = now.text.startsWith(text) ? now.text.slice(text.length) : now.text;
    const others = now.files.filter((file) => !files.includes(file));
    if (rest || others.length > 0) drafts.set(place, { text: rest, files: others });
    else drafts.delete(place);
    render();
  }

  return { draft: read(), change, drop };
}
