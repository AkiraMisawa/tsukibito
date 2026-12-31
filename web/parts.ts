import type { AddedPart } from "../shared/inquiries.ts";
import { plainLines, shortened } from "../shared/plainText.ts";
import { nameOf } from "../shared/projects.ts";

/**
 * Something in a file of the project, on a page in the browser, or in what is different in a copy, that
 * the user can add to a message
 */
export type Part = {
  /** For a page, its address. For a copy, `change` of `LinesPart` */
  file: { path: string; title: string };
  /** Only for a page: where it is there. See `PagePart` */
  at?: string;
  /** Only for a copy. See `LinesPart` */
  lines?: string;
  gone?: boolean;
  /** Only for lines: what the user says about just these, and what names that until it is sent */
  note?: { id: string; text: string };
  /** In Markdown, or what the marked words or the selected cells show. Empty for the whole file */
  text: string;
  /** For the user, if the text would tell too late which part it is */
  name?: string;
  /** The expert who has written the file last, and the request for which it was. null if no expert has */
  writer: Writer | null;
};

/** Adds a part to the next message, and lets the user go on there. `proposal` becomes its text, unless they have begun one. */
export type AddPart = (part: Part | null, proposal?: string) => void;

export type Writer = { name: string; request: string };

/** Enough to find the place. The expert can read the rest in the file */
export const PART_LENGTH = 300;

/** Whoever corrects a file has to find the place, so the marks of Markdown stay. */
export function toAddedPart({ file, at, lines, gone, note, text }: Part): AddedPart {
  if (at !== undefined) return { page: file.path, at, text };
  if (lines !== undefined) {
    return { change: file.path, lines, ...(gone && { gone }), text: shortened(text, PART_LENGTH), ...(note && { note: note.text }) };
  }
  return { file: file.path, ...(text && { text: shortened(text, PART_LENGTH) }) };
}

/** Whether a message would say no more with it. A part of a file names the file already. */
export const isIn = (parts: Part[], { file, at, lines, text }: Part): boolean =>
  parts.some(
    (part) => part.file.path === file.path && part.at === at && part.lines === lines && !part.note && (!text || part.text === text),
  );

/** Lines of a file as people read them, such as "price.py 8–13" */
export const nameLines = (path: string, lines: string) => `${nameOf(path)} ${lines.replace("-", "–")}`;

/** An address as people read it. One without encryption stays as it is, except on this computer. */
export const shortAddress = (url: string) =>
  url.replace(/^https:\/\/|^http:\/\/(?=localhost[:/])/, "").replace(/^([^/]+)\/$/, "$1");

/** Markdown without its marks, or cells side by side */
export function readable(text: string): string {
  const lines = plainLines(text);
  return (lines.length > 0 ? lines : text.split("\n").flatMap(toRow)).join("\n").replaceAll("\t", " · ");
}

/** A line of a table, or of code. The line below the names of the columns goes away. */
function toRow(line: string): string[] {
  if (!line.trimStart().startsWith("|")) return [line];
  return /^[\s|:-]+$/.test(line) ? [] : [line.split("|").map((cell) => cell.trim()).filter(Boolean).join(" · ")];
}

/**
 * What the message field offers to add: the file that is open beside the conversation, or what is
 * selected in it. It changes with every step of a selection, so only what shows it renders again.
 */
export class Offer {
  /** Reads it, because cells can change while they are selected. null if there is nothing to add */
  #read: (() => Part) | null = null;
  readonly #listeners = new Set<() => void>();

  get = () => this.#read;

  set(read: (() => Part) | null): void {
    this.#read = read;
    for (const listener of this.#listeners) listener();
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };
}
