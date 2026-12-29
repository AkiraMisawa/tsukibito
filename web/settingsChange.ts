import { createContext } from "react";
import type { SettingsView } from "../shared/settings.ts";

/** Tells the rest of the screen about settings that were changed outside of their page. */
export const SettingsChangeContext = createContext<(view: SettingsView) => void>(() => {});
