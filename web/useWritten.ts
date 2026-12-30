import { useEffect, useRef, useState } from "react";
import type { ChangedCopy, ChangedFile } from "../shared/chat.ts";

/** A file of one of the copies. The path in `key` begins with the name of the copy */
export type Shown = { key: string; repository: string; file: ChangedFile };

export const listFiles = (copies: ChangedCopy[]): Shown[] =>
  copies.flatMap(({ repository, files }) => files.map((file) => ({ key: `${repository}/${file.path}`, repository, file })));

/** A file that was written, and the hash of what it held before. null if it wasn't there */
export type Written = { key: string; before: string | null };

/** What was written last since the conversation has opened. `changes` is null while the app doesn't know */
export function useWritten(changes: ChangedCopy[] | null): Written | null {
  const known = useRef(changes);
  const [written, setWritten] = useState<Written | null>(null);
  useEffect(() => {
    if (!changes) return;
    const before = known.current && new Map(listFiles(known.current).map(({ key, file }) => [key, file]));
    known.current = changes;
    if (!before) return;
    const last = listFiles(changes).findLast(({ key, file }) => before.get(key)?.texts?.after !== file.texts?.after);
    if (last) setWritten({ key: last.key, before: before.get(last.key)?.texts?.after ?? last.file.texts?.before ?? null });
  }, [changes]);
  return written;
}
