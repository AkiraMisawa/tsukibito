import { useCallback, useEffect, useState } from "react";
import { pickLanguage } from "../shared/locales/index.ts";
import type { SettingsView } from "../shared/settings.ts";
import { usualShortcuts } from "../shared/shortcuts.ts";
import { fetchSettings } from "./api.ts";
import { AppearanceContext, useChosenAppearance } from "./appearance.ts";
import { LanguageContext } from "./language.ts";
import { LooksContext, useWantedLooks } from "./looks.ts";
import { askBeforeLeaving, useReturn } from "./leaving.ts";
import { SettingsChangeContext } from "./settingsChange.ts";
import { ShortcutsContext } from "./shortcuts.ts";
import { Workspace } from "./Workspace.tsx";

/** How often to look whether changed settings are in use */
const WAITING_CHECK_MS = 2000;

export function App() {
  /** undefined while loading, null if the settings can't be read */
  const [settings, setSettings] = useState<SettingsView | null>();
  const language = settings?.values.language ?? pickLanguage(navigator.languages);
  const appearance = useChosenAppearance(settings?.values.appearance);
  const looks = useWantedLooks(settings?.values, setSettings);
  const shortcuts = { ...usualShortcuts, ...settings?.values.shortcuts };

  useEffect(() => {
    fetchSettings().then(setSettings, () => setSettings(null));
  }, []);

  const check = useCallback(() => {
    const update = (next: SettingsView) =>
      setSettings((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
    fetchSettings().then(update, () => {});
  }, []);
  // The user may have changed the settings file in another editor.
  useReturn(check);

  const waiting = settings?.waiting;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(check, WAITING_CHECK_MS);
    return () => clearInterval(timer);
  }, [waiting, check]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(askBeforeLeaving, []);

  // Waiting keeps the page from appearing in the wrong language or size first.
  if (settings === undefined) return null;
  return (
    <LanguageContext value={language}>
      <AppearanceContext value={appearance}>
        <ShortcutsContext value={shortcuts}>
          <LooksContext value={looks}>
            <SettingsChangeContext value={setSettings}>
              <Workspace settings={settings} onSettingsChange={setSettings} />
            </SettingsChangeContext>
          </LooksContext>
        </ShortcutsContext>
      </AppearanceContext>
    </LanguageContext>
  );
}
