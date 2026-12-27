import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import { isShortcut } from "./keys.ts";

/** Here the list lies over the page. style.css has the same width */
const NARROW = matchMedia("(max-width: 820px)");
/** Where the browser remembers whether the list is open beside the page */
const STORED = "roster";
/** Where it remembers which parts of the list are folded */
const STORED_FOLDED = "roster-folded";

export type Part = "projects" | "experts";

function subscribe(onChange: () => void) {
  NARROW.addEventListener("change", onChange);
  return () => NARROW.removeEventListener("change", onChange);
}

/** Whether the list on the left is open. ⌘B, or Ctrl+B outside of macOS, opens and closes it. */
export function useRoster() {
  const isOver = useSyncExternalStore(subscribe, () => NARROW.matches);
  const [openOver, setOpenOver] = useState(false);
  const [openBeside, setOpenBeside] = useState(() => localStorage.getItem(STORED) !== "closed");
  const isOpen = isOver ? openOver : openBeside;

  function toggle() {
    if (isOver) return setOpenOver(!isOpen);
    setOpenBeside(!isOpen);
    localStorage.setItem(STORED, isOpen ? "closed" : "open");
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!isShortcut(event) || event.key.toLowerCase() !== "b") return;
    // Some browsers have a list of their own on this key.
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) toggle();
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    // Before the page, because a table takes keys, too.
    addEventListener("keydown", listener, { capture: true });
    return () => removeEventListener("keydown", listener, { capture: true });
  }, []);

  /** Lets go of the page again. Beside it, the list stays */
  const uncover = () => setOpenOver(false);
  return { isOpen, covers: isOver && isOpen, toggle, uncover };
}

/** Which parts of the list on the left are folded */
export function useFolded() {
  const [folded, setFolded] = useState<Part[]>(() =>
    JSON.parse(localStorage.getItem(STORED_FOLDED) ?? "[]"),
  );

  function toggle(part: Part) {
    const changed = folded.includes(part)
      ? folded.filter((other) => other !== part)
      : [...folded, part];
    setFolded(changed);
    localStorage.setItem(STORED_FOLDED, JSON.stringify(changed));
  }

  return { folded, toggle };
}
