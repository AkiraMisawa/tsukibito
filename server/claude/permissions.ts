import { isAbsolute, resolve } from "node:path";
import type { McpServerStatus } from "@anthropic-ai/claude-agent-sdk";
import { expandHome, readIfExists } from "../files.ts";
import type { Action } from "../permissions.ts";

type Input = Record<string, unknown>;

const WILDCARD = /[*?[\]{}()!]/;

/**
 * Spells out the paths in the input of a built-in tool. Some tools expand "~" or drop spaces, so
 * only this way they open what was judged.
 */
export function withFullPaths(tool: string, input: Input, directory: string): Input {
  const full = (path: unknown) => resolve(directory, expandHome(String(path ?? "").trim()));
  switch (tool) {
    case "Read":
    case "Edit":
    case "Write":
      return { ...input, file_path: full(input.file_path) };
    case "Grep":
      return { ...input, path: full(input.path) };
    case "Glob": {
      const pattern = String(input.pattern);
      if (!isAbsolute(pattern)) return { ...input, path: full(input.path) };
      const { folder, rest } = splitPattern(pattern);
      return { ...input, path: folder, pattern: rest };
    }
    default:
      return input;
  }
}

/** A tool of an MCP server, by the name that Claude Code gives it */
export function toToolAction(name: string, input: Input, server: string, status?: McpServerStatus[]): Action {
  const tool = name.slice(`mcp__${server}__`.length);
  const { tools = [] } = status?.find((one) => one.name === server) ?? {};
  const { annotations } = tools.find((one) => one.name === tool) ?? {};
  return { kind: "tool", server, tool, input, readOnly: annotations?.readOnly ?? false };
}

/**
 * Takes the input from `withFullPaths`. `hasSandbox` tells whether commands run in one unless they
 * ask to leave it.
 */
export function toAction(tool: string, input: Input, hasSandbox = false): Action {
  switch (tool) {
    case "Bash":
    case "PowerShell": {
      const sandboxed = hasSandbox && !input.dangerouslyDisableSandbox;
      return { kind: "command", command: String(input.command), sandboxed };
    }
    case "SandboxNetworkAccess":
      return { kind: "network", site: String(input.host) };
    case "WebFetch":
      return { kind: "page", url: String(input.url) };
    case "Read":
      return { kind: "read", path: String(input.file_path) };
    case "Grep":
      return { kind: "read", path: String(input.path) };
    case "Glob":
      if (String(input.pattern).includes("..")) return { kind: "other" };
      return { kind: "read", path: String(input.path) };
    case "Edit":
    case "Write": {
      const path = String(input.file_path);
      const before = readIfExists(path)?.replaceAll("\r\n", "\n");
      const content = before ? difference(before, input) : String(input.content ?? input.new_string);
      return { kind: "write", paths: [path], content };
    }
    default:
      return { kind: "other" };
  }
}

/** Splits an absolute pattern into the folder to search in and what to look for there. */
function splitPattern(pattern: string): { folder: string; rest: string } {
  const parts = pattern.split(/[\\/]/);
  const folders = parts.slice(0, -1);
  const wild = folders.findIndex((part) => WILDCARD.test(part));
  const count = wild === -1 ? folders.length : wild;
  return { folder: `${parts.slice(0, count).join("/")}/`, rest: parts.slice(count).join("/") };
}

/** What Edit or Write changes in a file, as a diff without the lines around it */
function difference(before: string, { content, old_string, new_string, replace_all }: Input): string {
  if (content !== undefined) return diff(before, String(content));
  const [from, to] = [String(old_string), String(new_string)];
  // The tool is less strict about quotes. Then show only the part that it replaces.
  if (!before.includes(from)) return diff(from, to);
  return diff(before, replace_all ? before.replaceAll(from, () => to) : before.replace(from, () => to));
}

function diff(before: string, after: string): string {
  const [old, new_] = [before.split("\n"), after.split("\n")];
  const shorter = Math.min(old.length, new_.length);
  let start = 0;
  while (start < shorter && old[start] === new_[start]) start++;
  let end = 0;
  while (end < shorter - start && old.at(-1 - end) === new_.at(-1 - end)) end++;
  const removed = old.slice(start, old.length - end);
  const added = new_.slice(start, new_.length - end);
  return [
    `@@ -${start + 1},${removed.length} +${start + 1},${added.length} @@`,
    ...removed.map((line) => `-${line}`),
    ...added.map((line) => `+${line}`),
  ].join("\n");
}
