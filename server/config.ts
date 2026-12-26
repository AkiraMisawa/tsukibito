import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { Config } from "../shared/config.ts";
import { parseConfig, readConfigText } from "./configFile.ts";
import { resolvePath } from "./files.ts";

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

/**
 * The environment for the Copilot runtime and the sign-in command.
 * GH_TOKEN and GITHUB_TOKEN would win over the sign-in, and they are usually there for something
 * else, so they are left out. COPILOT_GITHUB_TOKEN still works. Without a sign-in, Copilot would
 * take that of the GitHub CLI, so it gets a folder without one.
 */
export function copilotEnv(
  config: Config,
  home: string,
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const { GH_TOKEN: _gh, GITHUB_TOKEN: _github, ...rest } = env;
  const directory = copilotDirectory(home);
  return {
    ...rest,
    COPILOT_HOME: directory,
    COPILOT_GH_HOST: config.copilot.host,
    GH_CONFIG_DIR: join(directory, "gh"),
  };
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
