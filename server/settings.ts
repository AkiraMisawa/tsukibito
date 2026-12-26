import { z } from "zod";
import { efforts } from "../shared/effort.ts";
import { languages } from "../shared/locales/index.ts";
import type { Settings, SettingsView } from "../shared/settings.ts";
import { configPath, defaultExpertsDirectory, loadConfig, parseConfig, type Config } from "./config.ts";
import { readIfExists, writeJson } from "./files.ts";

const DEFAULT_KEY_VARIABLE = "AZURE_OPENAI_API_KEY";

const text = z.string().trim();

export const settingsSchema: z.ZodType<Settings> = z.strictObject({
  language: z.enum(languages).nullable(),
  instructions: text,
  defaultModel: text.min(1).nullable(),
  defaultEffort: z.enum(efforts).nullable(),
  expertsDirectory: text.min(1).nullable(),
  claude: z.boolean(),
  azure: z
    .strictObject({
      baseUrl: text,
      models: z.array(
        z.strictObject({ id: text.min(1), deployment: text.min(1).optional() }),
      ),
    })
    .nullable(),
});

export function viewSettings(home: string, env: NodeJS.ProcessEnv = process.env): SettingsView {
  const { language, instructions, defaultModel, defaultEffort, expertsDirectory, claude, azure } =
    loadConfig(home);
  const variable = azure?.apiKeyEnv ?? DEFAULT_KEY_VARIABLE;
  return {
    settings: {
      language: language ?? null,
      instructions,
      defaultModel: defaultModel ?? null,
      defaultEffort: defaultEffort ?? null,
      expertsDirectory: expertsDirectory ?? null,
      claude: claude.enabled,
      azure: azure
        ? {
            baseUrl: azure.baseUrl,
            models: azure.models.map(({ id, deployment }) => ({ id, deployment })),
          }
        : null,
    },
    configPath: configPath(home),
    defaultExpertsDirectory: defaultExpertsDirectory(home),
    azureKey: { variable, present: Boolean(env[variable]) },
  };
}

/** The content of config.json with the settings applied. Everything else in the file is kept. */
export function applySettings(home: string, settings: Settings): { file: object; config: Config } {
  const current = JSON.parse(readIfExists(configPath(home)) ?? "{}");
  const { language, instructions, defaultModel, defaultEffort, expertsDirectory, claude, azure } =
    settings;
  const models = azure?.models.map((model) => ({
    ...model,
    // Only the file has this setting, so keep it.
    efforts: current.azure?.models?.find(({ id }: { id: string }) => id === model.id)?.efforts,
  }));
  // JSON leaves out undefined values, so clearing a setting removes it from the file.
  const file = {
    ...current,
    language: language ?? undefined,
    instructions: instructions || undefined,
    defaultModel: defaultModel ?? undefined,
    defaultEffort: defaultEffort ?? undefined,
    expertsDirectory: expertsDirectory ?? undefined,
    claude: claude || current.claude ? { ...current.claude, enabled: claude } : undefined,
    azure: azure ? { ...current.azure, ...azure, models } : undefined,
  };
  return { file, config: parseConfig(JSON.stringify(file)) };
}

export function saveSettings(home: string, file: object): void {
  writeJson(configPath(home), file);
}
