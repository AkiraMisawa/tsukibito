import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";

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
  /** 新しい会話で最初に選ぶモデルのid。省略するとAzure OpenAI、GitHub Copilotの順で決まる */
  defaultModel: z.string().min(1).optional(),
  /** 毎回の会話に効かせたい、口調や前提などの指示 */
  instructions: z.string().default(""),
  /** つなぐMCPサーバー。名前と、VS Codeのmcp.jsonと同じ形の設定 */
  mcpServers: z.record(z.string().regex(/^[\w-]+$/), mcpServerSchema).default({}),
  /** 専門家のフォルダーを並べる場所。会社のリポジトリなどを指せる。省略すると設定と同じ場所のexperts */
  expertsDirectory: z.string().min(1).optional(),
  copilot: z
    .strictObject({ host: z.url({ protocol: /^https$/ }).default("https://github.com") })
    .prefault({}),
  azure: z
    .strictObject({
      baseUrl: z.url(),
      wireApi: z.enum(["responses", "completions"]).default("responses"),
      apiVersion: z.string().min(1).optional(),
      /** APIキーを入れておく環境変数の名前。キーそのものは設定ファイルに書かない */
      apiKeyEnv: z.string().min(1).default("AZURE_OPENAI_API_KEY"),
      models: z
        .array(
          z.strictObject({
            /** モデルの名前。扱える長さや画像の可否を決めるのに使う */
            id: z.string().min(1),
            /** デプロイ名。省略するとidと同じ */
            deployment: z.string().min(1).optional(),
          }),
        )
        .min(1),
    })
    .optional(),
});

export type Config = z.infer<typeof configSchema>;

/** 設定、会話の履歴、ログイン情報を置くフォルダー。変えるとアカウントごと切り替わる。 */
export function homeDirectory(env: NodeJS.ProcessEnv = process.env): string {
  return env.TSUKIBITO_HOME ? resolve(env.TSUKIBITO_HOME) : join(homedir(), ".tsukibito");
}

export function copilotDirectory(home: string): string {
  return join(home, "copilot");
}

/**
 * Copilotの実行部分とログイン用コマンドに渡す環境変数。
 * GH_TOKENとGITHUB_TOKENはログインより優先されるので、別の用途のものが使われないように外す。
 * トークンで使いたいときはCOPILOT_GITHUB_TOKENに入れる。
 */
export function copilotEnv(
  config: Config,
  home: string,
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const { GH_TOKEN: _gh, GITHUB_TOKEN: _github, ...rest } = env;
  return { ...rest, COPILOT_HOME: copilotDirectory(home), COPILOT_GH_HOST: config.copilot.host };
}

export function loadConfig(home: string): Config {
  const path = join(home, "config.json");
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return configSchema.parse({});
    throw error;
  }
  return parseConfig(text, path);
}

export function parseConfig(text: string, path = "config.json"): Config {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new Error(`${path} をJSONとして読めません: ${(error as Error).message}`);
  }
  const result = configSchema.safeParse(json);
  if (!result.success) {
    throw new Error(`${path} の内容に誤りがあります\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
