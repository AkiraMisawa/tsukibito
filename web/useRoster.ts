import { useState } from "react";
import { useNarrow } from "./useNarrow.ts";
import { useShortcut } from "./useShortcut.ts";

/** Where the browser remembers whether the list is open beside the page */
const STORED = "roster";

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
