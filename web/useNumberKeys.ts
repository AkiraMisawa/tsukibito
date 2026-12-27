import { useEffect, useEffectEvent, useState } from "react";

const isMac = /^Mac/.test(navigator.platform);
/** The key to hold. Browsers and other apps use the same one to switch with a number */
const MODIFIER = isMac ? "Meta" : "Control";
/** Long enough that copying with the keyboard shows nothing */
const HOLD_MS = 400;

/** For the attribute that tells screen readers about it */
export const numberKey = (number: number) => `${MODIFIER}+${number}`;

/**
 * Opens one of the first nine links with its number and ⌘, or Ctrl outside of macOS. Returns
 * whether to show the numbers, which is while that key is held.
 */
export function useNumberKeys(links: string[], onNavigate: () => void): boolean {
  const [shown, setShown] = useState(false);

  const open = useEffectEvent((event: KeyboardEvent): boolean => {
    const isHeld = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    // The place of the key, because some keyboards have the digits on the shifted level.
    const [, digit] = /^Digit([1-9])$/.exec(event.code) ?? [];
    const link = links[Number(digit) - 1];
    if (!isHeld || event.altKey || event.shiftKey || !link) return false;
    // Otherwise the browser would switch to another tab.
    event.preventDefault();
    event.stopPropagation();
    location.hash = link;
    onNavigate();
    return true;
  });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const hide = () => {
      clearTimeout(timer);
      setShown(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      // The numbers stay after one is used, for the next one.
      if (open(event) || event.repeat) return;
      hide();
      if (event.key === MODIFIER) timer = setTimeout(() => setShown(true), HOLD_MS);
    };
    const onKeyUp = ({ key }: KeyboardEvent) => key === MODIFIER && hide();
    // Before the page, because a table takes keys, too.
    addEventListener("keydown", onKeyDown, { capture: true });
    addEventListener("keyup", onKeyUp);
    // Whoever switches to another app releases the key there.
    addEventListener("blur", hide);
    return () => {
      hide();
      removeEventListener("keydown", onKeyDown, { capture: true });
      removeEventListener("keyup", onKeyUp);
      removeEventListener("blur", hide);
    };
  }, []);

  return shown;
}
