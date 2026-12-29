import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { Config } from "../shared/config.ts";
import { parseConfig, readConfigText } from "./configFile.ts";
import { expandHome, resolvePath } from "./files.ts";

export type { Config };
export { configPath, parseConfig } from "./configFile.ts";

/** Holds settings, conversations and sign-ins. Another folder means another set of all of them. */
export function homeDirectory(env: NodeJS.ProcessEnv = process.env): string {
  return env.TSUKIBITO_HOME ? resolve(env.TSUKIBITO_HOME) : join(homedir(), ".tsukibito");
}

export function copilotDirectory(home: string): string {
  return join(home, "copilot");
}

/** Holds what the Claude Agent SDK keeps, and the conversations as the app saves them. */
export function claudeDirectory(home: string): string {
  return join(home, "claude");
}

export function defaultExpertsDirectory(home: string): string {
  return join(home, "experts");
}

export function facesPath(home: string): string {
  return join(home, "faces.json");
}

export function expertsDirectory(config: Config, home: string): string {
  return config.expertsDirectory
    ? resolvePath(config.expertsDirectory, home)
    : defaultExpertsDirectory(home);
}

/** The repository that a build for a team names, for users who don't name one */
export function defaultSharedRepository(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.TSUKIBITO_EXPERTS || null;
}

/** Where the model for voice input comes from, unless the settings say otherwise */
export function defaultModelSource(env: NodeJS.ProcessEnv = process.env): string {
  return env.TSUKIBITO_MODELS || "https://huggingface.co";
}

/** The repository with the shared experts, and where its copy is on this computer */
export function sharedExperts(
  config: Config,
  home: string,
): { address: string; directory: string; ownExperts: string } | null {
  const repository = config.sharing.repository ?? defaultSharedRepository();
  if (!repository) return null;
  const { address, folder } = findRepository(repository, config);
  return { address, directory: join(home, "shared", folder), ownExperts: expertsDirectory(config, home) };
}

/** The repository with the settings and own experts of the user, and where Git keeps its files */
export function personalRepository(
  config: Config,
  home: string,
): { name: string; address: string; gitDirectory: string } | null {
  const name = config.personalRepository;
  if (!name) return null;
  const { address, folder } = findRepository(name, config);
  return { name, address, gitDirectory: join(home, "personal", `${folder}.git`) };
}

/** `folder` is a name for the files of the app about it. */
function findRepository(
  repository: string,
  { copilot }: Config,
): { address: string; folder: string } {
  const address = /^[\w.-]+\/[\w.-]+$/.test(repository)
    ? new URL(`${repository}.git`, copilot.host).href
    : expandHome(repository);
  // The name is for people who look into the folder, the rest keeps two repositories apart.
  const [name] = /[\w.-]*$/.exec(address.replace(/(\.git)?[\\/]*$/, ""))!;
  const hash = createHash("sha256").update(address).digest("hex").slice(0, 8);
  return { address, folder: `${name}-${hash}` };
}

/**
 * The environment for the Copilot runtime and the sign-in command.
 * GH_TOKEN and GITHUB_TOKEN would win over the sign-in, and they are usually there for something
 * else, so they are left out. COPILOT_GITHUB_TOKEN still works.
 */
export function copilotEnv(
  config: Config,
  home: string,
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const { GH_TOKEN: _gh, GITHUB_TOKEN: _github, ...rest } = env;
  return { ...rest, COPILOT_HOME: copilotDirectory(home), COPILOT_GH_HOST: config.copilot.host };
}

/**
 * The environment for Claude Code, which the Claude Agent SDK runs, and its sign-in command.
 * Variables for other uses of Claude are left out, such as a key that would be charged unnoticed.
 */
export function claudeEnv(
  { claude }: Config,
  home: string,
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const others = Object.entries(env).filter(([name]) => !/^(ANTHROPIC|CLAUDE)/i.test(name));
  return {
    ...Object.fromEntries(others),
    ...(claude.apiKeyEnv && { ANTHROPIC_API_KEY: env[claude.apiKeyEnv] }),
    ...(claude.baseUrl && { ANTHROPIC_BASE_URL: claude.baseUrl }),
    CLAUDE_CONFIG_DIR: join(claudeDirectory(home), "sdk"),
    CLAUDE_CODE_TMPDIR: join(claudeDirectory(home), "tmp"),
  };
}

export function loadConfig(home: string): Config {
  return parseConfig(readConfigText(home));
}
