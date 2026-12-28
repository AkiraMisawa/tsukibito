import type { Message } from "../shared/chat.ts";
import { plainLines, shortened } from "../shared/plainText.ts";
import { isIncoming } from "./appMessages.ts";

const MAX_LENGTH = 200;

/** What an agent has written last about its current message, in one line: a question, or else how it begins */
export function gistOf(messages: Message[]): string | undefined {
  const replies = messages.slice(messages.findLastIndex(isIncoming) + 1);
  const text = replies.findLast(({ role, text }) => role === "assistant" && text.trim())?.text ?? "";
  const lines = plainLines(text);
  const line = questionIn(lines) ?? lines[0];
  return line && shortened(line, MAX_LENGTH);
}

/** The last one. A full stop inside a number or a name doesn't end a sentence. */
function questionIn(lines: string[]): string | undefined {
  const question = /(?:[^。！？!?.]|\.(?!\s))+[?？](?![\w/=&])/g;
  return lines.flatMap((line) => line.match(question) ?? []).at(-1)?.trim();
}
