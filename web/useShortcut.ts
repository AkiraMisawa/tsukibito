import { useEffect, useEffectEvent } from "react";
import { isShortcut } from "./keys.ts";

/** Does something when `key` is pressed with ⌘, or Ctrl outside of macOS. null leaves the key to others. */
export function useShortcut(key: string, onPress: (() => void) | null): void {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!onPress || !isShortcut(event) || event.key.toLowerCase() !== key) return;
    // Some browsers do something else on this key.
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) onPress();
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    // Before the page, because a table takes keys, too.
    addEventListener("keydown", listener, { capture: true });
    return () => removeEventListener("keydown", listener, { capture: true });
  }, []);
}
