import { useEffect, useEffectEvent, useState } from "react";
import { isShortcut, MODIFIER } from "./keys.ts";

/** Long enough that copying with the keyboard shows nothing */
const HOLD_MS = 400;

/**
 * Whether the user holds ⌘, or Ctrl outside of macOS, and looks for what to press with it. That ends
 * with any other key, unless `onKey` says that it was one of those.
 */
export function useHeld(onKey: (event: KeyboardEvent) => boolean = () => false): boolean {
  const [isHeld, setHeld] = useState(false);
  const press = useEffectEvent(onKey);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const release = () => {
      clearTimeout(timer);
      setHeld(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (press(event) || event.repeat) return;
      release();
      if (event.key === MODIFIER && isShortcut(event)) timer = setTimeout(() => setHeld(true), HOLD_MS);
    };
    const onKeyUp = ({ key }: KeyboardEvent) => key === MODIFIER && release();
    // Before the page, because a table takes keys, too.
    addEventListener("keydown", onKeyDown, { capture: true });
    addEventListener("keyup", onKeyUp);
    // Whoever switches to another app releases the key there.
    addEventListener("blur", release);
    return () => {
      release();
      removeEventListener("keydown", onKeyDown, { capture: true });
      removeEventListener("keyup", onKeyUp);
      removeEventListener("blur", release);
    };
  }, []);

  return isHeld;
}
