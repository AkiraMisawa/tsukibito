import { useEffect, useRef, type RefObject } from "react";

/** Moves to a part of a page once it is there, if the user has come for it. */
export function useAim(isAim: boolean, isReady: boolean): RefObject<HTMLElement | null> {
  const part = useRef<HTMLElement>(null);
  useEffect(() => {
    if (isAim && isReady) part.current?.scrollIntoView();
  }, [isAim, isReady]);
  return part;
}
