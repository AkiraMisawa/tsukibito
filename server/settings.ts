import { z } from "zod";
import type { FileChange, SettingChange, SettingsView } from "../shared/settings.ts";
import { defaultExpertsDirectory, defaultModelSource, defaultSharedRepository } from "./config.ts";
import { configPath, jsonSchema } from "./configFile.ts";
import type { Host } from "./host.ts";

export const settingChangeSchema: z.ZodType<SettingChange> = z.strictObject({
  path: z.array(z.string().min(1)).min(1),
  value: z.json().optional(),
});

export const fileChangeSchema: z.ZodType<FileChange> = z.strictObject({
  text: z.string(),
  base: z.string(),
});

const schema = jsonSchema();

export function viewSettings(host: Host, env: NodeJS.ProcessEnv = process.env): SettingsView {
  const { home, config, values, problem, waiting } = host;
  const variable = config.azure.apiKeyEnv;
  return {
    values,
    schema,
    configPath: configPath(home),
    defaultExpertsDirectory: defaultExpertsDirectory(home),
    defaultSharedRepository: defaultSharedRepository(env),
    defaultModelSource: defaultModelSource(env),
    azureKey: { variable, present: Boolean(env[variable]) },
    problem,
    waiting,
  };
}
