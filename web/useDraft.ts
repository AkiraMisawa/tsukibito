import { useUnfinished } from "./unfinished.ts";

const NONE: File[] = [];

/** A message that stays while the user looks at something else, by the place where they write it */
export function useDraft(place: string, initialText: string) {
  const text = useUnfinished(`${place} message`, initialText, { lasting: true });
  // Only the page can hold files.
  const files = useUnfinished(`${place} files`, NONE);

  return {
    text: text.value,
    files: files.value,
    setText: text.set,
    setFiles: files.set,
    /** Keeps only what was added after this was sent. */
    drop(sentText: string, sentFiles: File[]) {
      let rest = "";
      text.set((now) => (rest = now.startsWith(sentText) ? now.slice(sentText.length) : now));
      if (!rest) text.finish();
      files.set((now) => now.filter((file) => !sentFiles.includes(file)));
    },
  };
}
