import type { McpSdkServerConfigWithInstance, McpServerConfig } from "@anthropic-ai/claude-agent-sdk";
import { binaryType } from "../attachments.ts";
import type { Config } from "../config.ts";
import type { Tool } from "../engine.ts";

type Sdk = typeof import("@anthropic-ai/claude-agent-sdk");

/** Our own tools reach Claude as those of an MCP server with this name. */
const OWN_SERVER = "tsukibito";

/** Permission is not needed to look up the parameters of a tool. */
export const SEARCH_TOOL = "ToolSearch";

/** The names that the UI has texts for */
const COMMON_NAMES: Record<string, string> = {
  Read: "view",
  Grep: "grep",
  Glob: "glob",
  Edit: "edit",
  Write: "create",
  WebFetch: "web_fetch",
  Bash: "bash",
  PowerShell: "bash",
};

export function ownName(tool: string): string {
  return `mcp__${OWN_SERVER}__${tool}`;
}

/** What the UI calls a tool. `servers` are the MCP servers of the conversation. */
export function identify(name: string, servers: string[]): { tool: string; server?: string } {
  if (name.startsWith(ownName(""))) return { tool: name.slice(ownName("").length) };
  const server = servers.find((server) => name.startsWith(`mcp__${server}__`));
  if (server !== undefined) return { tool: name.slice(`mcp__${server}__`.length), server };
  return { tool: COMMON_NAMES[name] ?? name };
}

/** `onLog` gets what a tool wants to save with the conversation, by the id of the call. */
export function ownServer(
  { createSdkMcpServer, tool }: Sdk,
  chatId: string,
  tools: Tool[],
  onLog: (callId: string, log: string) => void,
): Record<string, McpSdkServerConfigWithInstance> {
  const definitions = tools.map(({ name, description, parameters, rare, run }) =>
    tool(
      name,
      description,
      parameters.shape,
      async (input, extra) => {
        const { signal, _meta } = extra as Extra;
        const callId = _meta["claudecode/toolUseId"];
        const output = await run(input, { chatId, callId, signal });
        const { text, log, picture } = typeof output === "string" ? { text: output } : output;
        if (log !== undefined) onLog(callId, log);
        const image = picture && { type: "image" as const, mimeType: binaryType(picture)!, data: picture.toString("base64") };
        return { content: [{ type: "text", text }, ...(image ? [image] : [])] };
      },
      // Only tools that are marked as reading run at the same time. Ours ask the user themselves.
      { alwaysLoad: !rare, annotations: { readOnlyHint: true } },
    ),
  );
  return { [OWN_SERVER]: createSdkMcpServer({ name: OWN_SERVER, tools: definitions }) };
}

type Extra = { signal: AbortSignal; _meta: { "claudecode/toolUseId": string } };

export function toSdkServers(servers: Config["mcpServers"]): Record<string, McpServerConfig> {
  return Object.fromEntries(
    Object.entries(servers).map(([name, server]) => {
      if (!("command" in server)) return [name, server as McpServerConfig];
      const { command, args, env } = server;
      return [name, { type: "stdio", command, args, env }];
    }),
  );
}
