// The keys that the user can choose, written as in "Mod+Shift+B". Mod is ⌘ on macOS and Ctrl
// elsewhere, so that the same settings fit every computer.

export const shortcutNames = ["list", "pane"] as const;
export type ShortcutName = (typeof shortcutNames)[number];
/** What has no keys is empty */
export type Shortcuts = Record<ShortcutName, string>;

export const usualShortcuts: Shortcuts = { list: "Mod+B", pane: "Mod+." };

export const SHORTCUT_PATTERN = /^(Mod\+(Shift\+)?\S)?$/i;

/**
 * Keys that copy, search, enlarge or close windows everywhere, and the numbers of the list on the
 * left. A browser never gives some of them to a page.
 */
const NEEDED = /\+[\dACFHMNQRTVWXYZ+=-]$/i;
export const isNeeded = (keys: string) => NEEDED.test(keys);

export const areSame = (some: string, others: string) => some.toUpperCase() === others.toUpperCase();
