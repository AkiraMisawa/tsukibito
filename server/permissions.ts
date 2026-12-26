import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Question } from "../shared/chat.ts";

/** Something the model wants to do with a tool that is not ours */
export type Action =
  | { kind: "page"; url: string }
  | { kind: "tool"; server: string; tool: string; input: unknown }
  | { kind: "read"; path: string }
  /** `content` is the new file, or the difference to the current one */
  | { kind: "write"; paths: string[]; content: string }
  | { kind: "other" };

/** The answer to an action. The model gets the reason */
export type Verdict = { allowed: true } | { allowed: false; reason: string };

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
export function judge(action: Action, { directory, folders }: Access): Judgement {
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
      const readable = [directory ?? [], folders].flat();
      if (readable.some((folder) => isInside(path, folder))) return { kind: "allow" };
      return {
        kind: "deny",
        reason: `${path} can't be read. Only the expert's own folder and those that the user has allowed can.`,
      };
    }
    case "write": {
      if (!directory) break;
      const files = new Set<string>();
      for (const path of action.paths) {
        const file = writablePlace(resolve(directory, path), directory);
        if (file === null) {
          const writable = WRITABLE.map((name) => join(directory, name)).join(" and ");
          return { kind: "deny", reason: `Only files in ${writable} can be written.` };
        }
        files.add(file);
      }
      return { kind: "ask", question: { kind: "write", files: [...files], content: action.content } };
    }
  }
  return { kind: "deny", reason: "This is not available." };
}

/** Names a file as "knowledge/a.md" for the user, or gives null where an expert can't write. */
function writablePlace(path: string, directory: string): string | null {
  for (const name of WRITABLE) {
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
function routeInside(path: string, folder: string): string | null {
  const target = realPath(path);
  const root = realPath(folder);
  if (target === null || root === null) return null;
  const route = relative(root, target);
  return route === ".." || route.startsWith(`..${sep}`) || isAbsolute(route) ? null : route;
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
