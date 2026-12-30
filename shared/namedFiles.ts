// Files that a message names. Their names lead to the place where the app shows them.
import type { ShownFile } from "./projects.ts";

/** Where the app shows such a file */
export type NamedFile =
  /** As the project of the conversation names it */
  | { kind: "project"; project: string; file: string }
  /** In what that project uses where the user has it. `path` is complete */
  | { kind: "given"; project: string; path: string }
  /** Something that an expert knows */
  | { kind: "note"; expert: string; file: string }
  /** Beside the conversation, because it has no other place in the app */
  | { kind: "beside" };

/** By the name in the message. Those that the app doesn't find are left out */
export type NamedFiles = Record<string, NamedFile>;

/** From the first to the last one, counted from 1 */
export type Lines = [first: number, last: number];

/** One of the kind "beside" */
export type FileBeside = ShownFile & {
  /** The last part of its name */
  name: string;
  /** Where it is in the copy of a repository, whose name comes first. Not set for other files */
  inCopy?: string;
  /** Those that the name leads to */
  lines?: Lines;
  isImage: boolean;
  /** In bytes */
  size: number;
  /** ISO 8601 */
  modifiedAt: string;
};

/** How many the app looks for at once */
export const MOST_NAMES = 200;
export const LONGEST_NAME = 500;

const ENDING = /\.[\p{L}\d]{1,10}$/u;
/** As compilers and models write lines behind a name, and as GitHub does */
const LINES = /(?::(\d+)(?:-(\d+)|:\d+)?|#L(\d+)(?:-L?(\d+))?)$/;

/** Separates the lines from the name of a file that comes before them. null if there are none */
export function splitLines(name: string): { name: string; lines: Lines } | null {
  const [all, first, last, start, end] = LINES.exec(name) ?? [];
  if (!all) return null;
  const from = Number(first ?? start);
  return { name: name.slice(0, -all.length), lines: [from, Math.max(from, Number(last ?? end ?? from))] };
}

/** Whether it is worth looking for. Most code in a message is something else, such as a function. */
export function canBeFile(name: string): boolean {
  if (!name || name.length > LONGEST_NAME || /[\p{Cc}]/u.test(name) || isWebAddress(name)) return false;
  return ENDING.test(splitLines(name)?.name ?? name) || /[\\/]/.test(name);
}

/** A file without a folder and a line in it, such as price.py:42. That looks like an address, too. */
export const isAtLine = (address: string): boolean => /^[^:/?#]+\.[\p{L}\d]{1,10}:\d[\d:-]*$/u.test(address);

/** Whether a link leads out of the app, or to one of its pages. The C: of Windows is no such beginning. */
export const isWebAddress = (address: string): boolean =>
  /^(?:#|\/\/|(?!file:)[a-z][a-z\d+.-]+:)/i.test(address) && !isAtLine(address);
