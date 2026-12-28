const isMac = /^Mac/.test(navigator.platform);

/** The key to hold for a shortcut, ⌘ or Ctrl */
export const MODIFIER = isMac ? "Meta" : "Control";

/** Whether that key is held, and no other. In a spreadsheet, the keys mean what they do in Excel. */
export const isShortcut = ({ metaKey, ctrlKey, altKey, shiftKey, target }: KeyboardEvent): boolean =>
  (isMac ? metaKey && !ctrlKey : ctrlKey && !metaKey) &&
  !altKey &&
  !shiftKey &&
  !(target instanceof Element && target.closest(".ex-sheet"));

/** For the attribute that tells screen readers about it */
export const shortcut = (key: string | number) => `${MODIFIER}+${key}`;

/** As people write it */
export const shortcutName = (key: string) => (isMac ? `⌘${key}` : `Ctrl+${key}`);
