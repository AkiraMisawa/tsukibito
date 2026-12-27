import { useSyncExternalStore } from "react";

/** Whether the window is at most this wide, in pixels. style.css has the same widths */
export function useNarrow(width: number): boolean {
  const query = `(max-width: ${width}px)`;
  return useSyncExternalStore(
    (onChange) => {
      const match = matchMedia(query);
      match.addEventListener("change", onChange);
      return () => match.removeEventListener("change", onChange);
    },
    () => matchMedia(query).matches,
  );
}
