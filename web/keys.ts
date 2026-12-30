import { areSame } from "../shared/shortcuts.ts";

const isMac = /^Mac/.test(navigator.platform);

/** The key to hold for a shortcut, ⌘ or Ctrl */
export const MODIFIER = isMac ? "Meta" : "Control";
export const MODIFIER_NAME = isMac ? "⌘" : "Ctrl";

/** In a spreadsheet, keys mean what they do in Excel. While the user chooses a shortcut, they do nothing. */
const isElsewhere = (target: EventTarget | null) =>
  target instanceof Element && target.closest(".ex-sheet, .recording") !== null;

const isHeld = ({ metaKey, ctrlKey, altKey }: KeyboardEvent) =>
  (isMac ? metaKey && !ctrlKey : ctrlKey && !metaKey) && !altKey;

/** Whether that key is held, and no other */
export const isShortcut = (event: KeyboardEvent): boolean =>
  isHeld(event) && !event.shiftKey && !isElsewhere(event.target);

/** What the user presses, written as in the settings. null if that can't be a shortcut */
export function keysOf(event: KeyboardEvent): string | null {
  const { key, shiftKey } = event;
  if (!isHeld(event) || key.length !== 1 || key === " ") return null;
  return `Mod+${shiftKey ? "Shift+" : ""}${key.toUpperCase()}`;
}

/** Whether the user presses these keys, for the app and not for what has the focus */
export const isPressed = (event: KeyboardEvent, keys: string): boolean =>
  !isElsewhere(event.target) && areSame(keysOf(event) ?? "", keys);

/** For the attribute that tells screen readers about it */
export const forScreenReaders = (keys: string) => keys.replace(/^Mod/i, MODIFIER);

/** Without the key to hold for it */
export const keyAlone = (keys: string) => keys.replace(/^Mod\+/i, "").replace(/^Shift\+/i, isMac ? "⇧" : "Shift+");

/** As people write it */
export const nameOfKeys = (keys: string) =>
  isMac ? keys.replace(/^Mod\+Shift\+/i, "⇧⌘").replace(/^Mod\+/i, "⌘") : keys.replace(/^Mod/i, "Ctrl");
