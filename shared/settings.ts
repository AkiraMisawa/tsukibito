import type { Effort } from "./effort.ts";
import type { Language } from "./locales/index.ts";
import type { Problem } from "./problems.ts";

/** The settings that can be changed in the UI. null stands for the default. */
export type Settings = {
  language: Language | null;
  instructions: string;
  defaultModel: string | null;
  defaultEffort: Effort | null;
  expertsDirectory: string | null;
  /** Whether Claude is offered */
  claude: boolean;
  azure: { baseUrl: string; models: { id: string; deployment?: string }[] } | null;
};

export type SettingsView = {
  settings: Settings;
  configPath: string;
  /** Used while `expertsDirectory` is null */
  defaultExpertsDirectory: string;
  /** The environment variable with the Azure OpenAI key. The key itself never reaches the UI */
  azureKey: { variable: string; present: boolean };
};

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
