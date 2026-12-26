import { explain } from "../shared/problems.ts";
import type { SettingsView } from "../shared/settings.ts";
import { useTexts } from "./language.ts";

/** Says when the app doesn't run with what the settings file says. */
export function SettingsNotice({ view: { problem, waiting } }: { view: SettingsView }) {
  const texts = useTexts();
  if (problem) {
    return (
      <p className="notice error" role="alert">
        {explain(texts, problem)}
        {problem.code === "config-invalid" && `\n${texts.settings.mistake}`}
      </p>
    );
  }
  return waiting ? <p className="notice">{texts.settings.waiting}</p> : null;
}
