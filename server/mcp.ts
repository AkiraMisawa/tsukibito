import type { Problem } from "../shared/problems.ts";
import type { Config } from "./config.ts";
import { UserError } from "./errors.ts";

const ENV_REFERENCE = /\$\{env:([^}]+)\}/g;

/** The configured MCP servers, with ${env:NAME} replaced by the environment variable. */
export function mcpServers(
  config: Config,
  env: NodeJS.ProcessEnv = process.env,
): Config["mcpServers"] {
  const fill = (text: string) =>
    text.replace(ENV_REFERENCE, (_, name: string) => {
      const value = env[name];
      if (value === undefined) throw new UserError("mcp-variable-missing", name);
      return value;
    });
  const fillAll = (values: Record<string, string>) =>
    Object.fromEntries(Object.entries(values).map(([key, value]) => [key, fill(value)]));

  return Object.fromEntries(
    Object.entries(config.mcpServers).map(([name, server]) => {
      if ("command" in server) {
        return [name, { ...server, args: server.args.map(fill), env: fillAll(server.env) }];
      }
      return [name, { ...server, url: fill(server.url), headers: fillAll(server.headers) }];
    }),
  );
}

/** Why a server can't be used, or null. The SDKs report the same names for its state. */
export function serverProblem(status: string, error = "unknown error"): Problem | null {
  switch (status) {
    case "failed":
      return { code: "unexpected", detail: error };
    case "needs-auth":
      return { code: "mcp-needs-sign-in" };
    default:
      return null;
  }
}
