import { isShortcut } from "./keys.ts";
import { useHeld } from "./useHeld.ts";

/**
 * Opens one of the first nine links with its number and ⌘, or Ctrl outside of macOS. Returns
 * whether to show the numbers, which is while that key is held.
 */
export function useNumberKeys(links: string[], onNavigate: () => void): boolean {
  // The numbers stay after one is used, for the next one.
  return useHeld((event) => {
    // The place of the key, because some keyboards have the digits on the shifted level. Programs
    // that press keys may not name it.
    const [, digit] = /^(?:Digit)?([1-9])$/.exec(event.code || event.key) ?? [];
    const link = links[Number(digit) - 1];
    if (!isShortcut(event) || !link) return false;
    // Otherwise the browser would switch to another tab.
    event.preventDefault();
    event.stopPropagation();
    location.hash = link;
    onNavigate();
    return true;
  });
}
