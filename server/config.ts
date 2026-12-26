import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";
import { efforts } from "../shared/effort.ts";
import { languages, type Language } from "../shared/locales/index.ts";
import { UserError } from "./errors.ts";
import { readIfExists, resolvePath } from "./files.ts";

const mcpServerSchema = z.union([
  z.strictObject({
    type: z.enum(["stdio", "local"]).default("stdio"),
    command: z.string().min(1),
    args: z.array(z.string()).default([]),
    env: z.record(z.string(), z.string()).default({}),
    tools: z.array(z.string()).optional(),
  }),
  z.strictObject({
    type: z.enum(["http", "sse"]).default("http"),
    url: z.string().min(1),
    headers: z.record(z.string(), z.string()).default({}),
    tools: z.array(z.string()).optional(),
  }),
]);

const configSchema = z.strictObject({
  port: z.int().min(1).max(65535).default(4321),
  /** The language of the UI. Follows the browser when omitted */
  language: z.enum(languages as [Language, ...Language[]]).optional(),
  /** Model id for new conversations. When omitted, Azure OpenAI comes before GitHub Copilot */
  defaultModel: z.string().min(1).optional(),
  /** How much models think, unless an expert or a request says otherwise */
  defaultEffort: z.enum(efforts).optional(),
  /** Added to the instructions of every conversation */
  instructions: z.string().default(""),
  /** MCP servers by name, in the same form as "servers" in the mcp.json of VS Code */
  mcpServers: z.record(z.string().regex(/^[\w-]+$/), mcpServerSchema).default({}),
  /** US dollars per million tokens of the Azure OpenAI models, by their id */
  prices: z
    .record(
      z.string(),
      z.strictObject({ input: z.number().min(0), cached: z.number().min(0), output: z.number().min(0) }),
    )
    .default({}),
  /** Where the folders of the experts are. It can point into a company repository */
  expertsDirectory: z.string().min(1).optional(),
  copilot: z
    .strictObject({ host: z.url({ protocol: /^https$/ }).default("https://github.com") })
    .prefault({}),
  claude: z
    .strictObject({
      /** Whether its models are offered */
      enabled: z.boolean().default(false),
      /** The environment variable with an API key. Without it, the sign-in in a terminal is used */
      apiKeyEnv: z.string().min(1).optional(),
      baseUrl: z.url().optional(),
    })
    .prefault({}),
  azure: z
    .strictObject({
      baseUrl: z.url(),
      wireApi: z.enum(["responses", "completions"]).default("responses"),
      apiVersion: z.string().min(1).optional(),
      /** The environment variable that holds the API key. The key must not be in this file */
      apiKeyEnv: z.string().min(1).default("AZURE_OPENAI_API_KEY"),
      models: z
        .array(
          z.strictObject({
            /** The model name. It tells the SDK about context size, image input and so on */
            id: z.string().min(1),
            /** The deployment name, if it differs from the id */
            deployment: z.string().min(1).optional(),
            /** The levels of effort it takes, if they are not the usual ones */
            efforts: z.array(z.enum(efforts)).optional(),
          }),
        )
        .min(1),
    })
    .optional(),
});

export type Config = z.infer<typeof configSchema>;

/** Holds settings, conversations and sign-ins. Another folder means another set of all of them. */
export function homeDirectory(env: NodeJS.ProcessEnv = process.env): string {
  return env.TSUKIBITO_HOME ? resolve(env.TSUKIBITO_HOME) : join(homedir(), ".tsukibito");
}

export function configPath(home: string): string {
  return join(home, "config.json");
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
  return parseConfig(readIfExists(configPath(home)) ?? "{}");
}

export function parseConfig(text: string): Config {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new UserError("config-invalid", (error as Error).message);
  }
  const result = configSchema.safeParse(json);
  if (!result.success) throw new UserError("config-invalid", z.prettifyError(result.error));
  return result.data;
}
