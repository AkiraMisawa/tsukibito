import type { FileChange } from "../shared/chat.ts";
import { useUnfinished } from "./unfinished.ts";

type File = Pick<FileChange, "version" | "texts">;

/** A file as the user has seen it. `text` is the hash of what it held, null if it had no text */
type Seen = { version: string; text: string | null };

/** Whether the user has seen a file as it is now, or as it was before it changed again */
export type SeenState = "seen" | "changed" | null;

/** Which files of a change the user has seen. `key` is the name of the repository with the path. */
export function useSeen(chatId: string) {
  const { value: marks, set } = useUnfinished<Record<string, Seen>>(`${chatId} seen`, {}, { lasting: true });

  function stateOf(key: string, { version, texts }: File): SeenState {
    const mark = marks[key];
    if (!mark) return null;
    if (mark.version === version) return "seen";
    // It has been published since, so everything in it is new again.
    return mark.text === texts?.before ? null : "changed";
  }

  return {
    stateOf,
    /** The hash of what the file held when the user saw it */
    textOf: (key: string): string | null => marks[key]?.text ?? null,
    toggle(key: string, file: File) {
      const { [key]: _, ...others } = marks;
      const mark = { version: file.version, text: file.texts?.after ?? null };
      set(stateOf(key, file) === "seen" ? others : { ...others, [key]: mark });
    },
  };
}
