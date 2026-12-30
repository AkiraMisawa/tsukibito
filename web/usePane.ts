import { useEffect, useEffectEvent, useState } from "react";
import { flushSync } from "react-dom";
import { useNarrow } from "./useNarrow.ts";
import { useShortcut } from "./useShortcut.ts";

/** Where the browser remembers whether the pane is open beside the page */
const STORED = "pane";

export type Pane = {
  isOpen: boolean;
  toggle: () => void;
  /** Closes it if it covers the page. */
  uncover: () => void;
};

/**
 * The pane on the right, or null if the page has none. A shortcut closes it and opens it again.
 *
 * `isNamed` is whether the `address` of the page names what the pane shows, such as a request. It is
 * undefined while that isn't known. `stays` is whether the pane has something to show without that, too.
 */
export function usePane(address: string, isNamed: boolean | undefined, stays: boolean): Pane | null {
  const isOver = useNarrow(1240);
  /** Beside a page where the pane stays, it is open until the user closes it. */
  const [openBeside, setOpenBeside] = useState(() => localStorage.getItem(STORED) !== "closed");
  /** Elsewhere it is open for what the user has opened in it. */
  const [openHere, setOpenHere] = useState(false);
  const [before, setBefore] = useState<string>();
  const [isOpen, setOpen] =
    stays && !isOver ? ([openBeside, setOpenBeside] as const) : ([openHere, setOpenHere] as const);

  // Whoever opens something in the pane wants to see it. A reload opens nothing.
  if (isNamed !== undefined && before !== address) {
    setBefore(address);
    setOpenHere(isNamed);
    if (isNamed && before !== undefined) setOpen(true);
  }

  useEffect(() => localStorage.setItem(STORED, openBeside ? "open" : "closed"), [openBeside]);

  // A link to what the address names already doesn't change the address.
  const onClick = useEffectEvent(({ target }: MouseEvent) => {
    const link = target instanceof Element && target.closest("a");
    if (link && isNamed && link.href === location.href) setOpen(true);
  });
  useEffect(() => {
    const listener = (event: MouseEvent) => onClick(event);
    addEventListener("click", listener);
    return () => removeEventListener("click", listener);
  }, []);

  const pane =
    stays || isNamed
      ? { isOpen, toggle: () => setOpen(!isOpen), uncover: () => isOver && setOpen(false) }
      : null;
  useShortcut("pane", pane && (() => press(pane.toggle)));
  return pane;
}

function press(toggle: () => void) {
  const isInside = document.activeElement?.closest(".half.pane");
  flushSync(toggle);
  // Whoever was in it goes on in the message of the page.
  if (isInside) document.querySelector<HTMLElement>(".half:not(.pane) .composer textarea")?.focus();
}
