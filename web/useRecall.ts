import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from "react";
import { isComposing } from "./enter.ts";
import { hasOneRow, isAtEdge } from "./rows.ts";
import { useUnfinished } from "./unfinished.ts";

/** What the user has written before, for the keys up and down */
export type Earlier = {
  /** In this conversation, newest first */
  here: () => string[];
  /** The ids of other conversations, newest first */
  elsewhere: () => string[];
  /** Gets what the user has written in one of those, newest first. */
  read: (chatId: string) => Promise<string[]>;
};

type Recalled = {
  /** How many messages back */
  steps: number;
  text: string;
  /** What the user was writing when they began to go back */
  written: string;
};

type Options = {
  area: RefObject<HTMLTextAreaElement | null>;
  place: string;
  text: string;
  setText: (text: string) => void;
  earlier: Earlier | undefined;
};

/**
 * Up in the first row brings the message before back into the field, and down in the last row the one
 * after it, until what the user was writing is there again. Whatever they change is a new text.
 */
export function useRecall(options: Options) {
  const { area, place, text, earlier } = options;
  const { value: recalled, set, finish } = useUnfinished<Recalled | null>(`${place} recalled`, null, {
    lasting: true,
  });
  // What loads goes on with what there is by then.
  const now = useRef({ ...options, recalled });
  now.current = { ...options, recalled };
  /** What was written in those of `elsewhere` that are read already */
  const loaded = useRef(new Map<string, string[]>());
  /** How far the user has gone while more loads. null if nothing does */
  const ahead = useRef<number>(null);
  const cursor = useRef<"first" | "last" | null>(null);

  useLayoutEffect(() => {
    if (!cursor.current) return;
    const element = area.current!;
    // From there, the same key goes on to the next message.
    const at = cursor.current === "last" || hasOneRow(element) ? text.length : 0;
    element.setSelectionRange(at, at);
    element.scrollTop = at === 0 ? 0 : element.scrollHeight;
    cursor.current = null;
  }, [text]);

  /** The same text several times in a row counts once. */
  function list(): string[] {
    const { here, elsewhere } = now.current.earlier!;
    // What was elsewhere can have come to the screen since.
    const others = new Set(elsewhere());
    const texts = [...loaded.current].flatMap(([id, texts]) => (others.has(id) ? texts : []));
    return [...here(), ...texts].filter((text, index, all) => text !== all[index - 1]);
  }
  const nextChat = () => now.current.earlier?.elsewhere().find((id) => !loaded.current.has(id));

  function current(): Recalled {
    const { recalled, text } = now.current;
    return recalled?.text === text ? recalled : { steps: 0, text, written: text };
  }

  function show(steps: number) {
    const { written } = current();
    const text = steps === 0 ? written : list()[steps - 1]!;
    if (text !== now.current.text) cursor.current = steps > current().steps ? "first" : "last";
    if (steps === 0) finish();
    else set({ steps, text, written });
    now.current.setText(text);
  }

  /** Goes as far as the user has asked for, once everything up to there is loaded. */
  async function load(by: 1 | -1) {
    const { text, earlier } = now.current;
    const { steps } = current();
    ahead.current = by;
    for (let id = nextChat(); id && list().length < steps + ahead.current; id = nextChat()) {
      loaded.current.set(id, await earlier!.read(id).catch(() => []));
    }
    const next = Math.max(0, Math.min(steps + ahead.current, list().length));
    ahead.current = null;
    // The user may have gone on typing, or to another page.
    if (area.current && now.current.text === text && next !== steps) show(next);
  }

  /** Returns whether there is something in that direction. */
  function go(by: 1 | -1): boolean {
    if (!earlier) return false;
    if (ahead.current !== null) {
      ahead.current += by;
      return true;
    }
    const next = current().steps + by;
    if (next < 0 || (by === 1 && next > list().length && !nextChat())) return false;
    if (next <= list().length) show(next);
    else void load(by);
    return true;
  }

  /** Returns whether the key has done something, so that the cursor stays. */
  function onKeyDown(event: KeyboardEvent): boolean {
    const { key, shiftKey, altKey, ctrlKey, metaKey } = event;
    if (shiftKey || altKey || ctrlKey || metaKey || isComposing(event)) return false;
    if (key === "ArrowUp") return isAtEdge(area.current!, "first") && go(1);
    if (key === "ArrowDown") return isAtEdge(area.current!, "last") && go(-1);
    return false;
  }

  return { onKeyDown, finish };
}
