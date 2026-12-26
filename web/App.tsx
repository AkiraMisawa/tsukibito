import { useEffect, useState } from "react";
import { pickLanguage } from "../shared/locales/index.ts";
import type { SettingsView } from "../shared/settings.ts";
import { fetchSettings } from "./api.ts";
import { LanguageContext } from "./language.ts";
import { Workspace } from "./Workspace.tsx";

export function App() {
  /** undefined while loading, null if the settings can't be read */
  const [settings, setSettings] = useState<SettingsView | null>();
  const language = settings?.settings.language ?? pickLanguage(navigator.languages);

  useEffect(() => {
    fetchSettings().then(setSettings, () => setSettings(null));
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // The browser asks in its own words whether to leave the page.
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", onBeforeUnload);
    return () => removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  // Waiting keeps the page from appearing in the wrong language first.
  if (settings === undefined) return null;
  return (
    <LanguageContext value={language}>
      <Workspace settings={settings} onSettingsChange={setSettings} />
    </LanguageContext>
  );
}
