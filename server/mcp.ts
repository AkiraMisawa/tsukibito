import type { MCPServerConfig } from "@github/copilot-sdk";
import type { Config } from "./config.ts";

const ENV_REFERENCE = /\$\{env:([^}]+)\}/g;

/** 設定に書かれたMCPサーバー。${env:名前} は環境変数の値に置き換える。 */
export function mcpServers(
  config: Config,
  env: NodeJS.ProcessEnv = process.env,
): Record<string, MCPServerConfig> {
  const fill = (text: string, server: string) =>
    text.replace(ENV_REFERENCE, (_, name: string) => {
      const value = env[name];
      if (value === undefined) {
        throw new Error(`MCPサーバー ${server} に使う環境変数 ${name} がありません`);
      }
      return value;
    });
  const fillAll = (values: Record<string, string>, server: string) =>
    Object.fromEntries(Object.entries(values).map(([key, value]) => [key, fill(value, server)]));

  return Object.fromEntries(
    Object.entries(config.mcpServers).map(([name, server]): [string, MCPServerConfig] => {
      if ("command" in server) {
        const args = server.args.map((arg) => fill(arg, name));
        return [name, { ...server, args, env: fillAll(server.env, name) }];
      }
      const url = fill(server.url, name);
      return [name, { ...server, url, headers: fillAll(server.headers, name) }];
    }),
  );
}
