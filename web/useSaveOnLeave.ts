import { useEffect, useEffectEvent, useRef } from "react";

/**
 * Saves a field when the user leaves it. A key such as ⌘1 or the browser's Back takes the page away
 * with the field, which then never hears that it has lost the focus.
 */
export function useSaveOnLeave(save: () => void) {
  const inside = useRef(false);
  const leave = useEffectEvent(() => {
    if (inside.current) save();
  });
  useEffect(() => () => leave(), []);
  return {
    onFocus: () => {
      inside.current = true;
    },
    onBlur: () => {
      inside.current = false;
      save();
    },
  };
}
