import { createContext } from "react";
import type { Quote } from "../shared/inquiries.ts";
import { plainLines } from "../shared/plainText.ts";

/** Something in a conversation, or in a result, that the user can reply to */
export type Said = {
  /** All of it, in Markdown, or the words or cells that the user has marked */
  text: string;
  /** Who has said it */
  name: string;
  /** The request in which an expert has said it. null if the conversation itself is with them */
  request: string | null;
  /** The file of the project in which it stands. `name` and `request` then say who has written it */
  file?: { path: string; title: string };
};

/** Begins a reply. null where there is nobody to reply to */
export const ReplyContext = createContext<((said: Said) => void) | null>(null);

/** A quote as the user reads it. Only one of a file still has the marks of Markdown. */
export const quoted = ({ text, from }: Quote) => (/^(files|memory)\//.test(from ?? "") ? readable(text) : text);

/** Markdown without its marks */
export function readable(text: string): string {
  const lines = plainLines(text);
  return (lines.length > 0 ? lines : text.split("\n").flatMap(toRow)).join("\n").replaceAll("\t", " · ");
}

/** A line of a table, or of code. The line below the names of the columns goes away. */
function toRow(line: string): string[] {
  if (!line.trimStart().startsWith("|")) return [line];
  return /^[\s|:-]+$/.test(line) ? [] : [line.split("|").map((cell) => cell.trim()).filter(Boolean).join(" · ")];
}
