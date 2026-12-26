import { useEffect, useState, type FormEvent } from "react";
import type { Models } from "../shared/chat.ts";
import { languages, locales, type Language } from "../shared/locales/index.ts";
import { explain, type Problem } from "../shared/problems.ts";
import type { Settings, SettingsView } from "../shared/settings.ts";
import { AccountSettings } from "./AccountSettings.tsx";
import { fetchModels, saveSettings, toProblem } from "./api.ts";
import { EffortPicker, offeredEfforts } from "./EffortPicker.tsx";
import { useTexts } from "./language.ts";
import { ModelPicker } from "./ModelPicker.tsx";

type Props = { view: SettingsView; onChange: (view: SettingsView) => void };

export function SettingsPage({ view, onChange }: Props) {
  const texts = useTexts();
  const { settings, azureKey, configPath, defaultExpertsDirectory } = view;
  const [instructions, setInstructions] = useState(settings.instructions);
  const [defaultModel, setDefaultModel] = useState(settings.defaultModel ?? "");
  const [defaultEffort, setDefaultEffort] = useState(settings.defaultEffort);
  const [expertsDirectory, setExpertsDirectory] = useState(settings.expertsDirectory ?? "");
  const [claude, setClaude] = useState(settings.claude);
  const [azureUrl, setAzureUrl] = useState(settings.azure?.baseUrl ?? "");
  const [azureModels, setAzureModels] = useState(formatModels(settings.azure));
  const [models, setModels] = useState<Models | null>(null);
  const [state, setState] = useState<"editing" | "saving" | "saved">("editing");
  const [problem, setProblem] = useState<Problem | null>(null);

  const report = (error: unknown) => setProblem(toProblem(error));
  const loadModels = () => fetchModels().then(setModels, report);

  useEffect(() => void loadModels(), []);

  async function save(changed: Settings) {
    setProblem(null);
    setState("saving");
    try {
      onChange(await saveSettings(changed));
      setState("saved");
    } catch (error) {
      report(error);
      setState("editing");
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const models = parseModels(azureModels);
    await save({
      ...settings,
      instructions,
      defaultModel: defaultModel || null,
      defaultEffort,
      expertsDirectory: expertsDirectory.trim() || null,
      claude,
      azure: azureUrl.trim() || models.length > 0 ? { baseUrl: azureUrl, models } : null,
    });
    await loadModels();
  }

  return (
    <main>
      <div className="column settings">
        <section>
          <h2 id="language">{texts.settings.language}</h2>
          <select
            aria-labelledby="language"
            value={settings.language ?? ""}
            onChange={(event) =>
              void save({ ...settings, language: (event.target.value || null) as Language | null })
            }
          >
            <option value="">{texts.settings.languageAuto}</option>
            {languages.map((language) => (
              <option key={language} value={language}>
                {locales[language].languageName}
              </option>
            ))}
          </select>
        </section>

        <AccountSettings onChange={loadModels} onError={report} />

        <form onSubmit={submit} onChange={() => setState("editing")}>
          <section>
            <h2>{texts.settings.conversations}</h2>
            <label>
              {texts.settings.instructions}
              <textarea
                rows={3}
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
              />
              <small>{texts.settings.instructionsHint}</small>
            </label>
            <label>
              {texts.settings.defaultModel}
              <ModelPicker
                options={models?.options ?? []}
                value={defaultModel}
                noneLabel={texts.settings.defaultModelAuto}
                onChange={setDefaultModel}
              />
            </label>
            <div>
              <EffortPicker
                offered={offeredEfforts(models?.options ?? [], null)}
                value={defaultEffort}
                onChange={setDefaultEffort}
              />
              <small>{texts.settings.effortHint}</small>
            </div>
          </section>

          <section>
            <h2 id="experts-directory">{texts.settings.expertsDirectory}</h2>
            <input
              aria-labelledby="experts-directory"
              value={expertsDirectory}
              placeholder={defaultExpertsDirectory}
              onChange={(event) => setExpertsDirectory(event.target.value)}
            />
            <small>{texts.settings.expertsDirectoryHint}</small>
          </section>

          <section>
            <h2>{texts.settings.azure}</h2>
            <label>
              {texts.settings.azureUrl}
              <input
                type="url"
                value={azureUrl}
                placeholder="https://example.openai.azure.com"
                onChange={(event) => setAzureUrl(event.target.value)}
              />
            </label>
            <label>
              {texts.settings.azureModels}
              <textarea
                rows={2}
                value={azureModels}
                onChange={(event) => setAzureModels(event.target.value)}
              />
              <small>{texts.settings.azureModelsHint}</small>
            </label>
            <small>
              {azureKey.present
                ? texts.settings.azureKeySet(azureKey.variable)
                : texts.settings.azureKeyMissing(azureKey.variable)}
            </small>
          </section>

          <section>
            <h2>{texts.settings.claude}</h2>
            <label className="check">
              <input
                type="checkbox"
                checked={claude}
                onChange={(event) => setClaude(event.target.checked)}
              />
              {texts.settings.claudeOn}
            </label>
            {settings.claude && models && <ClaudeState models={models} />}
            <small>{texts.settings.claudeHint(configPath)}</small>
          </section>

          <section>
            {problem && (
              <p className="notice error" role="alert">
                {explain(texts, problem)}
              </p>
            )}
            <div className="choices">
              <button type="submit" className="main" disabled={state === "saving"}>
                {texts.settings.save}
              </button>
              {state === "saved" && <span role="status">{texts.settings.saved}</span>}
            </div>
            <small>{texts.settings.other(configPath)}</small>
          </section>
        </form>
      </div>
    </main>
  );
}

/** Whether Claude can be used, or what is missing */
function ClaudeState({ models: { options, problems } }: { models: Models }) {
  const texts = useTexts();
  const problem = problems.find(({ code }) => code.startsWith("claude-"));
  if (problem) return <p className="notice">{explain(texts, problem)}</p>;
  if (!options.some(({ provider }) => provider === "claude")) return null;
  return (
    <p>
      <span className="chip done">{texts.settings.claudeReady}</span>
    </p>
  );
}

/** One model per line: "id" or "id = deployment" */
function formatModels(azure: Settings["azure"]): string {
  const models = azure?.models ?? [];
  return models.map(({ id, deployment }) => (deployment ? `${id} = ${deployment}` : id)).join("\n");
}

function parseModels(text: string): NonNullable<Settings["azure"]>["models"] {
  const lines = text.split("\n").filter((line) => line.trim());
  return lines.map((line) => {
    const [id = "", deployment = ""] = line.split("=").map((part) => part.trim());
    return deployment ? { id, deployment } : { id };
  });
}
