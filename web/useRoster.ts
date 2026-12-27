import { useState } from "react";
import { useNarrow } from "./useNarrow.ts";
import { useShortcut } from "./useShortcut.ts";

/** Where the browser remembers whether the list is open beside the page */
const STORED = "roster";
/** Where it remembers which parts of the list are folded */
const STORED_FOLDED = "roster-folded";

export type Part = "projects" | "experts";

/** Whether the list on the left is open. ⌘B, or Ctrl+B outside of macOS, opens and closes it. */
export function useRoster() {
  const isOver = useNarrow(820);
  const [openOver, setOpenOver] = useState(false);
  const [openBeside, setOpenBeside] = useState(() => localStorage.getItem(STORED) !== "closed");
  const isOpen = isOver ? openOver : openBeside;

  function toggle() {
    if (isOver) return setOpenOver(!isOpen);
    setOpenBeside(!isOpen);
    localStorage.setItem(STORED, isOpen ? "closed" : "open");
  }
  useShortcut("b", toggle);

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
