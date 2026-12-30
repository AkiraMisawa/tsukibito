import { useEffect, useEffectEvent, useState } from "react";
import { settingsLink } from "./place.ts";
import { useEscape } from "./useEscape.ts";

/** What pages show again when the user comes back from the settings, by name */
const kept = new Map<string, unknown>();
/** Gives the same as it is now */
const readers = new Map<string, () => unknown>();

const isInSettings = () => location.hash.startsWith(settingsLink);

// This comes before the listener that changes the page, or there would be nothing left to read.
addEventListener("hashchange", () => {
  if (isInSettings()) for (const [name, read] of readers) kept.set(name, read());
});

/** Keeps something for when the user comes back from the settings, and returns what was kept before. */
export function useKept<T>(name: string, read: () => T): T | undefined {
  const [before] = useState(() => kept.get(name) as T | undefined);
  const readNow = useEffectEvent(read);
  useEffect(() => {
    readers.set(name, () => readNow());
    return () => void readers.delete(name);
  }, [name]);
  return before;
}

/** A state that is the same again when the user comes back from the settings, or opens the pane with it again */
export function useKeptState<T>(name: string, initial: T) {
  const [value, setValue] = useState(() => (kept.get(name) as T | undefined) ?? initial);
  useKept(name, () => value);
  const keep = useEffectEvent(() => kept.set(name, value));
  useEffect(() => () => void keep(), [name]);
  return [value, setValue] as const;
}

/** The page from which the user has come to the settings */
export type WayBack = { link: string; title: string | undefined };

/**
 * The way back from the settings, or null on another page and if they were opened first. Escape goes
 * it, too. `title` is what the page on the screen is about.
 */
export function useWayBack(inSettings: boolean, title: string | undefined): WayBack | null {
  const [last, setLast] = useState<WayBack | null>(null);
  const { hash } = location;
  // The address can already be another one than what is on the screen.
  if (!inSettings && !isInSettings() && (last?.link !== hash || last.title !== title)) {
    setLast({ link: hash, title });
  }

  // Whoever goes somewhere else has no place to come back to.
  useEffect(() => {
    if (!inSettings) kept.clear();
  }, [inSettings, hash]);

  const back = inSettings ? last : null;
  useEscape(back && ((event) => isWriting(event.target) || location.assign(back.link || "#")));
  return back;
}

/** Whether the key belongs to a field, where what the user has typed isn't saved yet */
function isWriting(target: EventTarget | null): boolean {
  const field = 'input:not([type="checkbox"], [type="radio"]), textarea, select, [contenteditable]';
  return target instanceof Element && !!target.closest(field);
}
