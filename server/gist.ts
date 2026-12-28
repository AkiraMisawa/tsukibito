import type { Message } from "../shared/chat.ts";
import { isIncoming } from "./appMessages.ts";

const MAX_LENGTH = 200;

/** What an agent has written last about its current message, in one line: a question, or else how it begins */
export function gistOf(messages: Message[]): string | undefined {
  const replies = messages.slice(messages.findLastIndex(isIncoming) + 1);
  const text = replies.findLast(({ role, text }) => role === "assistant" && text.trim())?.text ?? "";
  const lines = text
    .split(/^\s*```.*$/m)
    // Every other part is code.
    .filter((_, index) => index % 2 === 0)
    .flatMap((part) => part.split("\n"))
    .filter((line) => !line.trimStart().startsWith("|"))
    .map(toPlain)
    .filter(Boolean);
  const line = questionIn(lines) ?? lines[0];
  return line && line.length > MAX_LENGTH ? `${line.slice(0, MAX_LENGTH)}…` : line;
}

/** The last one. A full stop inside a number or a name doesn't end a sentence. */
function questionIn(lines: string[]): string | undefined {
  const question = /(?:[^。！？!?.]|\.(?!\s))+[?？](?![\w/=&])/g;
  return lines.flatMap((line) => line.match(question) ?? []).at(-1)?.trim();
}

/** Takes away what Markdown adds to a line. */
function toPlain(line: string): string {
  return line
    .replace(/^\s*(?:#+|>|[-*+]|\d+[.)])\s+/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .trim();
}
