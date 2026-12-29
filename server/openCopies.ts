import { sep } from "node:path";

/** The copy of a repository that a conversation has. `place` names the repository on every computer */
export type OpenCopy = { name: string; place: string; directory: string };

/** The start of a command that goes to a folder, with or without quotes */
const GO_TO = /^\s*cd\s+(?:"([^"$`]+)"|'([^']+)'|([^\s;&|"'$`]+))\s*(?:&&|;|\n)\s*/;

/** The other way round */
export const goTo = (folder: string, command: string) => `cd "${folder}" && ${command}`;

/**
 * A command as it runs in the folder of a copy, whichever that is, and its repository. null if it
 * doesn't begin by going there, or names the folder once more.
 */
export function inCopy(command: string, copies: OpenCopy[]): { command: string; copy: OpenCopy } | null {
  const found = GO_TO.exec(command);
  if (!found) return null;
  const folder = found[1] ?? found[2] ?? found[3]!;
  const copy = copies.find(({ directory }) => folder === directory || folder.startsWith(directory + sep));
  const rest = command.slice(found[0].length).trim();
  if (!copy || !rest || rest.includes(copy.directory)) return null;
  const route = folder.slice(copy.directory.length + 1);
  if (!route) return { command: rest, copy };
  return /^[\w@+-][\w@+./\\-]*$/.test(route) && !route.includes("..") ? { command: `cd ${route} && ${rest}`, copy } : null;
}

/** The same. Without going anywhere, a command runs in the only copy. */
export function whereRun(command: string, copies: OpenCopy[]): { command: string; copy: OpenCopy } | null {
  const [only, ...others] = copies;
  return inCopy(command, copies) ?? (only && others.length === 0 ? { command: command.trim(), copy: only } : null);
}
