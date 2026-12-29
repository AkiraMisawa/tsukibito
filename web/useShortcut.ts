import { useEffect, useEffectEvent } from "react";
import type { ShortcutName } from "../shared/shortcuts.ts";
import { isPressed } from "./keys.ts";
import { useShortcuts } from "./shortcuts.ts";

/** Does something when the user presses the keys that the settings have for it. null leaves them to others. */
export function useShortcut(name: ShortcutName, onPress: (() => void) | null): void {
  const keys = useShortcuts()[name];
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!onPress || !keys || !isPressed(event, keys)) return;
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
