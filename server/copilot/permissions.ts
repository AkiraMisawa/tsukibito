import type { PermissionRequest } from "@github/copilot-sdk";
import type { Action } from "../permissions.ts";

/** Whether this is about an address in a command. Another request is about the command itself. */
export function isPartOfCommand(request: PermissionRequest): boolean {
  // The types lack it.
  return request.kind === "url" && "fullCommandText" in request;
}

/** `hasSandbox` tells whether commands run in a sandbox unless they ask to leave it. */
export function toAction(request: PermissionRequest, hasSandbox = false): Action {
  switch (request.kind) {
    case "shell": {
      const sandboxed = hasSandbox && !request.requestSandboxBypass;
      return { kind: "command", command: request.fullCommandText, sandboxed };
    }
    case "url":
      return { kind: "page", url: request.url };
    case "mcp": {
      const { serverName: server, toolName, args } = request;
      // The name arrives as "<server>-<tool>".
      const prefix = `${server}-`;
      const tool = toolName.startsWith(prefix) ? toolName.slice(prefix.length) : toolName;
      return { kind: "tool", server, tool, input: args ?? {} };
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
