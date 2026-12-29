import { useSyncExternalStore, type SetStateAction } from "react";

// What the user has typed but not sent or saved yet. It lives outside of the pages, because a page
// that goes away takes its state along.

type Entry = {
  value: unknown;
  /** What the user began to change, as JSON. Not set for something new */
  original?: string;
};

type Options = {
  /** Also after a reload and a restart. Only for what JSON can hold, and never for a secret */
  lasting?: boolean;
  /** What the user changes. `isOutdated` then says whether it is no longer what they began with */
  original?: unknown;
};

/** Before the name of the place in localStorage */
const PREFIX = "unfinished ";

const entries = new Map(load());
const listeners = new Set<() => void>();

function load(): [string, Entry][] {
  return Object.keys(localStorage).flatMap((key) => {
    if (!key.startsWith(PREFIX)) return [];
    return [[key.slice(PREFIX.length), { value: JSON.parse(localStorage.getItem(key)!) }]];
  });
}

function write(place: string, entry: Entry | null, lasting = false) {
  if (entry) entries.set(place, entry);
  else entries.delete(place);
  try {
    if (entry && lasting) localStorage.setItem(PREFIX + place, JSON.stringify(entry.value));
    else localStorage.removeItem(PREFIX + place);
  } catch {
    // It is full. What the user types still stays as long as the page.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export type Unfinished<T> = ReturnType<typeof useUnfinished<T>>;

/**
 * A state that stays while the user looks at something else, until `finish`.
 * @param place The id of what it belongs to, then a space and what it is. See `forget`
 * @param start The value as long as the user has begun nothing
 */
export function useUnfinished<T>(place: string, start: T, options: Options = {}) {
  const entry = useSyncExternalStore(subscribe, () => entries.get(place));
  const original = options.original === undefined ? undefined : JSON.stringify(options.original);

  return {
    value: entry ? (entry.value as T) : start,
    isOutdated: entry !== undefined && entry.original !== original,
    /** Like a state of React. A function gets what the value is by then. */
    set(next: SetStateAction<T>) {
      const before = entries.get(place) ?? { value: start, original };
      const value = next instanceof Function ? next(before.value as T) : next;
      const isStart = JSON.stringify(value) === JSON.stringify(start);
      write(place, isStart ? null : { ...before, value }, options.lasting);
    },
    /** For what is sent, saved or given up */
    finish: () => write(place, null),
  };
}

/** For what is deleted, such as a conversation: everything unfinished that belongs to it goes, too. */
export function forget(owner: string) {
  for (const place of [...entries.keys()]) if (place.startsWith(`${owner} `)) write(place, null);
}
