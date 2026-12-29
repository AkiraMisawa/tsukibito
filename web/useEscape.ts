import { useEffect, useEffectEvent } from "react";

/** Does something when Escape is pressed. null leaves the key to others, as does what opens over the page. */
export function useEscape(onPress: ((event: KeyboardEvent) => void) | null): void {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    // With an IME, the key takes back what it offers.
    if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
    if (!document.querySelector(":popover-open")) onPress?.(event);
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    addEventListener("keydown", listener);
    return () => removeEventListener("keydown", listener);
  }, []);
}
