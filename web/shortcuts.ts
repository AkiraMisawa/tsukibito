import { createContext, useContext } from "react";
import { usualShortcuts, type ShortcutName } from "../shared/shortcuts.ts";
import { forScreenReaders, nameOfKeys } from "./keys.ts";

/** The keys of the settings */
export const ShortcutsContext = createContext(usualShortcuts);

export const useShortcuts = () => useContext(ShortcutsContext);

/** For a button that does the same as a shortcut. `label` says what that is */
export function useShortcutHint(name: ShortcutName, label: string) {
  const keys = useShortcuts()[name];
  if (!keys) return { title: label };
  return { title: `${label} (${nameOfKeys(keys)})`, "aria-keyshortcuts": forScreenReaders(keys) };
}
