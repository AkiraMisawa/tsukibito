import type { ConfigFile, SettingGroup, SettingKey } from "./config.ts";
import type { Texts } from "./locales/index.ts";
import type { Problem } from "./problems.ts";

/** The part of a JSON schema that the settings page and the editor need */
export type SettingSchema = {
  type?: string;
  enum?: string[];
  default?: unknown;
  properties?: Record<string, SettingSchema>;
  title?: string;
  description?: string;
  group?: SettingGroup;
};

/** One line of the settings page */
export type Setting = { key: SettingKey; path: string[]; group: SettingGroup; schema: SettingSchema };

export type SettingsView = {
  values: ConfigFile;
  schema: SettingSchema;
  configPath: string;
  /** Used while there is no `expertsDirectory` */
  defaultExpertsDirectory: string;
  /** Used while there is no `sharing.repository` */
  defaultSharedRepository: string | null;
  /** Used while there is no `voice.modelSource` */
  defaultModelSource: string;
  /** The environment variable with the Azure OpenAI key. The key itself never reaches the UI */
  azureKey: { variable: string; present: boolean };
  /** What is wrong in the file. Until it is right, the app goes on with the last settings */
  problem: Problem | null;
  /** Whether changes are not in use yet, because a reply is in progress */
  waiting: boolean;
};

/** Removes the setting from the file if there is no `value`, so that it has its default again */
export type SettingChange = { path: string[]; value?: unknown };

/** `base` is the text that was edited, so that a change from elsewhere isn't lost */
export type FileChange = { text: string; base: string };

export type Account = {
  /** null for an account from an environment variable, which can't be changed in the UI */
  id: string | null;
  login: string;
  host: string;
  active: boolean;
  /** Whether conversations can use it now */
  canUse: boolean;
  /** Why GitHub refused it, for example because the sign-in has expired */
  problem: string | null;
};

export type Accounts = {
  accounts: Account[];
  /** The page to open while a sign-in is in progress */
  signInUrl: string | null;
  /** Why the last sign-in failed */
  problem: Problem | null;
};

/** The settings that `schema` has. Groups of settings are taken apart, lists and maps are not. */
export function listSettings(schema: SettingSchema, parent?: Pick<Setting, "path" | "group">): Setting[] {
  return Object.entries(schema.properties ?? {}).flatMap(([name, schema]) => {
    const group = schema.group ?? parent?.group;
    // Only $schema is in no group. It is not a setting.
    if (!group) return [];
    const path = [...(parent?.path ?? []), name];
    if (schema.properties) return listSettings(schema, { path, group });
    return { key: path.join(".") as SettingKey, path, group, schema };
  });
}

/** The schema with the names and explanations that an editor shows */
export function explainSchema(schema: SettingSchema, texts: Texts): SettingSchema {
  const explained = structuredClone(schema);
  for (const { key, schema } of listSettings(explained)) {
    const { title, help } = texts.settings.items[key];
    schema.title = title;
    schema.description = help;
  }
  return explained;
}
