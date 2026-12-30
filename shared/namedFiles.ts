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

/** One of the kind "beside" */
export type FileBeside = ShownFile & {
  /** The last part of its name */
  name: string;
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

/** Whether it is worth looking for. Most code in a message is something else, such as a function. */
export function canBeFile(name: string): boolean {
  if (!name || name.length > LONGEST_NAME || /[\p{Cc}]/u.test(name) || isWebAddress(name)) return false;
  return ENDING.test(name) || /[\\/]/.test(name);
}

/** Whether a link leads out of the app, or to one of its pages. The C: of Windows is no such beginning. */
export const isWebAddress = (address: string): boolean => /^(?:#|\/\/|(?!file:)[a-z][a-z\d+.-]+:)/i.test(address);
