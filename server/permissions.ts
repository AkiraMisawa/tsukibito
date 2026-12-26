import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { PermissionRequest } from "@github/copilot-sdk";
import type { Question } from "../shared/chat.ts";

/** What a conversation may touch on disk */
export type Access = {
  /**
   * The folder of the expert, or null outside of conversations with experts.
   * It can be read, and its knowledge and skills can be written if the user agrees.
   */
  directory: string | null;
  /** Other folders that can be read */
  folders: string[];
};

type Judgement =
  | { kind: "allow" }
  | { kind: "deny"; reason: string }
  | { kind: "ask"; question: Question };

const WRITABLE = ["knowledge", "skills"];

/** Decides whether the agent may do something, may not, or has to ask the user. */
export function judge(request: PermissionRequest, { directory, folders }: Access): Judgement {
  switch (request.kind) {
    case "url": {
      const site = URL.parse(request.url)?.hostname;
      if (!site) return { kind: "deny", reason: "The URL is not valid." };
      return { kind: "ask", question: { kind: "page", url: request.url, site } };
    }
    case "mcp": {
      const { serverName: server, toolName, args } = request;
      // The name arrives as "<server>-<tool>".
      const prefix = `${server}-`;
      const tool = toolName.startsWith(prefix) ? toolName.slice(prefix.length) : toolName;
      const input = JSON.stringify(args ?? {}, null, 2);
      return { kind: "ask", question: { kind: "tool", server, tool, input } };
    }
    case "read": {
      const path = resolve(directory ?? "", request.path);
      const readable = [directory ?? [], folders].flat();
      if (readable.some((folder) => isInside(path, folder))) return { kind: "allow" };
      return {
        kind: "deny",
        reason: `${path} can't be read. Only the expert's own folder and the "folders" in EXPERT.md can.`,
      };
    }
    case "write": {
      if (!directory) break;
      const edits = request.fileEdits ?? [];
      const edited = edits.flatMap(({ before, after }) => [before?.path ?? [], after?.path ?? []]);
      const paths = [request.fileName, ...edited.flat()].map((path) => resolve(directory, path));
      const writable = WRITABLE.map((name) => join(directory, name));
      if (!paths.every((path) => writable.some((folder) => isInside(path, folder)))) {
        return { kind: "deny", reason: `Only files in ${writable.join(" and ")} can be written.` };
      }
      const files = [...new Set(paths.map((path) => relative(directory, path)))];
      const isNew = edits.length > 0 && edits.every(({ before }) => !before);
      const content = (isNew && request.newFileContents) || withoutHeader(request.diff);
      return { kind: "ask", question: { kind: "write", files, content } };
    }
  }
  return { kind: "deny", reason: "This is not available." };
}

/** Drops the lines with file names and hashes from a diff. */
function withoutHeader(diff: string): string {
  const start = diff.search(/^@@/m);
  return start === -1 ? diff : diff.slice(start);
}

/** Whether a path is inside a folder, also after following symbolic links. */
export function isInside(path: string, folder: string): boolean {
  const target = realPath(path);
  const root = realPath(folder);
  if (target === null || root === null) return false;
  const route = relative(root, target);
  return route !== ".." && !route.startsWith(`..${sep}`) && !isAbsolute(route);
}

/** For a file that doesn't exist yet, follows the parents that do. Null for a dangling link. */
function realPath(path: string): string | null {
  try {
    return realpathSync.native(path);
  } catch {
    if (lstatSync(path, { throwIfNoEntry: false }) || dirname(path) === path) return null;
    const parent = realPath(dirname(path));
    return parent && join(parent, basename(path));
  }
}
