import type { MCPServerConfig } from "@github/copilot-sdk";
import type { Config } from "./config.ts";
import { UserError } from "./errors.ts";

/** The SDK adds this server for whoever is signed in to GitHub, although nobody has set it up. */
export const UNWANTED_SERVERS = ["github-mcp-server"];

const ENV_REFERENCE = /\$\{env:([^}]+)\}/g;

/** The configured MCP servers, with ${env:NAME} replaced by the environment variable. */
export function mcpServers(
  config: Config,
  env: NodeJS.ProcessEnv = process.env,
): Record<string, MCPServerConfig> {
  const fill = (text: string) =>
    text.replace(ENV_REFERENCE, (_, name: string) => {
      const value = env[name];
      if (value === undefined) throw new UserError("mcp-variable-missing", name);
      return value;
    });
  const fillAll = (values: Record<string, string>) =>
    Object.fromEntries(Object.entries(values).map(([key, value]) => [key, fill(value)]));

  return Object.fromEntries(
    Object.entries(config.mcpServers).map(([name, server]): [string, MCPServerConfig] => {
      if ("command" in server) {
        return [name, { ...server, args: server.args.map(fill), env: fillAll(server.env) }];
      }
      return [name, { ...server, url: fill(server.url), headers: fillAll(server.headers) }];
    }),
  );
}
