const isMac = /^Mac/.test(navigator.platform);

/** The key to hold for a shortcut, ⌘ or Ctrl */
export const MODIFIER = isMac ? "Meta" : "Control";

/** Whether that key is held, and no other */
export const isShortcut = ({ metaKey, ctrlKey, altKey, shiftKey }: KeyboardEvent): boolean =>
  (isMac ? metaKey && !ctrlKey : ctrlKey && !metaKey) && !altKey && !shiftKey;

/** For the attribute that tells screen readers about it */
export const shortcut = (key: string | number) => `${MODIFIER}+${key}`;

/** As people write it */
export const shortcutName = (key: string) => (isMac ? `⌘${key}` : `Ctrl+${key}`);
