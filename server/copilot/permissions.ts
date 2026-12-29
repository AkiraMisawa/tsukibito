import type { PermissionRequest } from "@microsoft/copilot-sdk";
import type { Action } from "../permissions.ts";

/** Whether this is about an address in a command. Another request is about the command itself. */
export function isPartOfCommand(request: PermissionRequest): boolean {
  // The types lack it.
  return request.kind === "url" && "fullCommandText" in request;
}

export const isShell = (tool: string) => tool === "bash" || tool === "powershell";

/** Whether a call runs a command outside of a sandbox */
export function leavesSandbox(tool: string, input: unknown, hasSandbox: boolean): boolean {
  const { dangerouslyDisableSandbox } = input as { dangerouslyDisableSandbox?: unknown };
  return isShell(tool) && (!hasSandbox || Boolean(dangerouslyDisableSandbox));
}

/**
 * `hasSandbox` tells whether commands run in a sandbox unless they ask to leave it. `servers` are the
 * names of the MCP servers, and `readOnly` is what one says about the tool.
 */
export function toAction(
  request: PermissionRequest,
  hasSandbox = false,
  servers: string[] = [],
  readOnly = false,
): Action {
  switch (request.kind) {
    case "shell": {
      const sandboxed = hasSandbox && !request.requestSandboxBypass;
      return { kind: "command", command: request.fullCommandText, sandboxed };
    }
    case "url":
      return { kind: "page", url: request.url };
    // Our own hook asks about commands and the tools of MCP servers, which are called "<server>-<tool>".
    case "hook": {
      const { toolName, toolArgs } = request;
      if (isShell(toolName)) {
        const { command } = toolArgs as { command: string };
        return { kind: "command", command, sandboxed: !leavesSandbox(toolName, toolArgs, hasSandbox) };
      }
      const [server] = servers
        .filter((name) => toolName.startsWith(`${name}-`))
        .sort((a, b) => b.length - a.length);
      if (server === undefined) return { kind: "other" };
      const tool = toolName.slice(server.length + 1);
      return { kind: "tool", server, tool, input: toolArgs ?? {}, readOnly };
    }
    case "read":
      return { kind: "read", path: request.path };
    case "write": {
      const edits = request.fileEdits ?? [];
      const edited = edits.flatMap(({ before, after }) => [before?.path ?? [], after?.path ?? []]);
      const isNew = edits.length > 0 && edits.every(({ before }) => !before);
      return {
        kind: "write",
        paths: [request.fileName, ...edited.flat()],
        content: (isNew && request.newFileContents) || withoutHeader(request.diff),
      };
    }
    default:
      return { kind: "other" };
  }
}

/** Drops the lines with file names and hashes from a diff. */
function withoutHeader(diff: string): string {
  const start = diff.search(/^@@/m);
  return start === -1 ? diff : diff.slice(start);
}
