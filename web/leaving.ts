import { useEffect } from "react";

let asks = true;

/** For links that open another program. The browser would ask whether to leave the page. */
export function leaveWithoutAsking(): void {
  asks = false;
  setTimeout(() => {
    asks = true;
  }, 1000);
}

/** Calls back when the user returns to the window from another program. */
export function useReturn(onReturn: () => void): void {
  useEffect(() => {
    addEventListener("focus", onReturn);
    return () => removeEventListener("focus", onReturn);
  }, [onReturn]);
}

/** The browser asks in its own words whether to leave the page. */
export function askBeforeLeaving(): () => void {
  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    if (asks) event.preventDefault();
  };
  addEventListener("beforeunload", onBeforeUnload);
  return () => removeEventListener("beforeunload", onBeforeUnload);
}
