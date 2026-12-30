import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { canBeFile, MOST_NAMES, type NamedFile, type NamedFiles } from "../shared/namedFiles.ts";
import { findNamedFiles } from "./api.ts";

/** A file beside a conversation, as a message there names it */
export type OpenFile = { chat: string; name: string };

export type NamedFilesValue = {
  /** The conversation that is on the screen */
  chat: string;
  /** Changes when files can be there that weren't before */
  stamp: string;
  find: (chat: string, name: string) => NamedFile | undefined;
  /** Looks for it, together with the others of the same moment */
  ask: (chat: string, name: string) => void;
  /** Where the app shows it. undefined if that is beside the conversation */
  linkTo: (chat: string, file: NamedFile) => string | undefined;
  open: OpenFile | undefined;
  onOpen: (file: OpenFile) => void;
};

export const NamedFilesContext = createContext<NamedFilesValue | null>(null);

/** What the messages on the screen name, by the conversation that each belongs to */
export function useNamedFiles({ chat, stamp, linkTo, open, onOpen }: Omit<NamedFilesValue, "find" | "ask">): NamedFilesValue {
  const [found, setFound] = useState<Record<string, NamedFiles>>({});
  const asked = useRef(new Map<string, Set<string>>());

  const ask = useCallback((chat: string, name: string) => {
    if (asked.current.size === 0) queueMicrotask(look);
    asked.current.set(chat, (asked.current.get(chat) ?? new Set()).add(name));
  }, []);

  function look() {
    for (const [chat, wanted] of asked.current) {
      const names = [...wanted];
      for (let start = 0; start < names.length; start += MOST_NAMES) {
        const some = names.slice(start, start + MOST_NAMES);
        findNamedFiles(chat, some).then(
          (files) => setFound((before) => ({ ...before, [chat]: { ...without(before[chat], some), ...files } })),
          // A name then stays a text, which it is without the app, too.
          () => {},
        );
      }
    }
    asked.current.clear();
  }

  const find = useCallback((chat: string, name: string) => found[chat]?.[name], [found]);
  // Every name looks at this again when it changes.
  return useMemo(() => ({ chat, stamp, find, ask, linkTo, open, onOpen }), [chat, stamp, find, linkTo, open]);
}

/** Where a name in a message leads. null for one that the app can't show */
export function useNamedFile(name: string, chat: string | undefined, isWriting = false) {
  const files = useContext(NamedFilesContext);
  const from = chat ?? files?.chat ?? "";
  const { stamp, ask } = files ?? {};
  // While somebody writes it, it is another one with each letter.
  const isWanted = !!files && !isWriting && canBeFile(name);
  useEffect(() => {
    if (isWanted) ask!(from, name);
  }, [isWanted, from, name, stamp]);

  const file = isWanted ? files.find(from, name) : undefined;
  if (!file) return null;
  const { open, linkTo, onOpen } = files!;
  const link = linkTo(from, file);
  return {
    link,
    isOpen: link === undefined ? open?.chat === from && open.name === name : undefined,
    onOpen: () => onOpen({ chat: from, name }),
  };
}

function without(files: NamedFiles = {}, names: string[]): NamedFiles {
  return Object.fromEntries(Object.entries(files).filter(([name]) => !names.includes(name)));
}
