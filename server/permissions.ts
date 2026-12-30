import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Question } from "../shared/chat.ts";

/** Something the model wants to do with a tool that is not ours */
export type Action =
  | { kind: "page"; url: string }
  /** `readOnly` is what the server says about the tool */
  | { kind: "tool"; server: string; tool: string; input: unknown; readOnly: boolean }
  | { kind: "read"; path: string }
  /** `content` is the new file, or the difference to the current one */
  | { kind: "write"; paths: string[]; content: string }
  /** `sandboxed` means that the engine keeps it from everything that `Workspace` doesn't allow */
  | { kind: "command"; command: string; sandboxed: boolean }
  /** What a command in the sandbox wants to connect to */
  | { kind: "network"; site: string }
  | { kind: "other" };

/** The answer to an action. The model gets the reason */
export type Verdict = { allowed: true } | { allowed: false; reason: string };

/** What a conversation may touch on disk */
export type Access = {
  /** The current folder, which can be read. null for a conversation without files */
  directory: string | null;
  /** The folders in it that can be written if the user agrees */
  writable: string[];
  /** Other folders and files that can be read */
  folders: string[];
  /** Those that the user has closed, whatever else opens them */
  closed: string[];
  /** The folder with the copies of repositories, where everything can be changed. null without any */
  workspace: string | null;
  /** Whether the code there comes from others, so that no command gets out unless the user agrees */
  foreign?: boolean;
};

type Ruling =
  | { kind: "allow" }
  | { kind: "deny"; reason: string }
  | { kind: "ask"; question: Question };

/** Decides whether the agent may do something, may not, or has to ask the user. */
export function applyRules(action: Action, { directory, writable, folders, closed, workspace }: Access): Ruling {
  switch (action.kind) {
    case "page": {
      const site = URL.parse(action.url)?.hostname;
      if (!site) return { kind: "deny", reason: "The URL is not valid." };
      return { kind: "ask", question: { ...action, site } };
    }
    case "tool": {
      const input = JSON.stringify(action.input, null, 2);
      return { kind: "ask", question: { ...action, input } };
    }
    case "read": {
      const path = resolve(directory ?? "", action.path);
      if (closed.some((folder) => isInside(path, folder))) {
        return { kind: "deny", reason: `${path} can't be read. The user has closed it.` };
      }
      const readable = [directory ?? [], folders, workspace ?? []].flat();
      if (readable.some((folder) => isInside(path, folder))) return { kind: "allow" };
      return {
        kind: "deny",
        reason: `${path} can't be read. Only the expert's own folder, those that the user has allowed and copies from open_repository can.`,
      };
    }
    case "write": {
      if (!directory) break;
      const paths = action.paths.map((path) => resolve(directory, path));
      if (workspace && paths.every((path) => isInCopy(path, workspace))) return { kind: "allow" };
      const files = new Set<string>();
      for (const path of paths) {
        const file = writablePlace(path, directory, writable);
        if (file === null) {
          const places = [
            ...writable.map((name) => join(directory, name)),
            ...(workspace ? ["copies from open_repository"] : []),
          ];
          const reason = `Only files in ${places.join(" and ")} can be written.`;
          return { kind: "deny", reason: places.length > 0 ? reason : "No files can be written." };
        }
        files.add(file);
      }
      return { kind: "ask", question: { kind: "write", files: [...files], content: action.content } };
    }
    case "command": {
      if (!workspace) break;
      const { command, sandboxed } = action;
      return sandboxed ? { kind: "allow" } : { kind: "ask", question: { kind: "command", command } };
    }
    case "network": {
      if (!workspace) break;
      if (!isLocal(action.site)) return { kind: "ask", question: { ...action, commands: [] } };
      const reason = "Commands in the sandbox can't reach servers on this computer.";
      return { kind: "deny", reason };
    }
  }
  return { kind: "deny", reason: "This is not available." };
}

/** Everything in the copy of a repository, except what could make Git start a program. */
function isInCopy(path: string, workspace: string): boolean {
  const route = routeInside(path, workspace);
  return route !== null && !route.toLowerCase().split(sep).includes(".git");
}

/** One of these servers is the app itself, where a command could answer its own questions. */
export function isLocal(site: string): boolean {
  return /^(localhost|.*\.localhost|127\..*|0\.0\.0\.0|\[?::1?\]?)\.?$/i.test(site);
}

/** Names a file as "knowledge/a.md" for the user, or gives null where an expert can't write. */
function writablePlace(path: string, directory: string, writable: string[]): string | null {
  for (const name of writable) {
    const route = routeInside(path, join(directory, name));
    if (route !== null) return join(name, route);
  }
  return null;
}

/** Whether a path is inside a folder, also after following symbolic links. */
export function isInside(path: string, folder: string): boolean {
  return routeInside(path, folder) !== null;
}

/** The way from a folder to a path inside it, after following symbolic links. Null outside. */
export function routeInside(path: string, folder: string): string | null {
  const target = realPath(path);
  const root = realPath(folder);
  return target === null || root === null ? null : routeBetween(root, target);
}

/** The same for paths without links */
export function routeBetween(root: string, target: string): string | null {
  const route = relative(root, target);
  return route === ".." || route.startsWith(`..${sep}`) || isAbsolute(route) ? null : route;
}

/** Whether there is something, or nobody can say */
function canExist(path: string): boolean {
  try {
    return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
  } catch {
    return true;
  }
}

/** For a file that doesn't exist yet, follows the parents that do. Null for a dangling link, or where the user may not look. */
export function realPath(path: string): string | null {
  try {
    return realpathSync.native(path);
  } catch {
    if (canExist(path) || dirname(path) === path) return null;
    const parent = realPath(dirname(path));
    return parent && join(parent, basename(path));
  }
}
