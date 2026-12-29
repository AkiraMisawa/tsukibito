import { z } from "zod";
import { normalize, wordsOf } from "../shared/words.ts";
import type { Agent } from "./agent.ts";
import { isImage, isPdf } from "./attachments.ts";
import type { Tool } from "./engine.ts";
import { readPdf } from "./pdf.ts";
import { tool } from "./tool.ts";

/** Characters that the model gets at once, as whole pages */
const MAX_READ_LENGTH = 20_000;
/** Of a text, which has no pages of its own */
const PAGE_LENGTH = 4000;
const MAX_FOUND = 10;
const EXCERPT_LENGTH = 200;

/** The name that messages with files give the model */
export const READ_ATTACHMENT = "read_attachment";

/** Opens what the user has attached. An agent that can't open files needs it for all of them, the others for PDFs. */
export function attachmentTool({ attachments }: Agent): Tool {
  return tool(
    READ_ATTACHMENT,
    "Read an attached file, from a page on or only what contains some words",
    z.strictObject({
      name: z.string(),
      page: z.int().min(1).optional(),
      words: z.string().optional().describe("Finds the pages that contain all of them, separated by spaces"),
      picture: z
        .boolean()
        .optional()
        .describe("Shows the page of a PDF as it looks. For charts, scans and tables, whose empty cells the text leaves out"),
    }),
    async ({ name, page = 1, words = "", picture = false }, { chatId, signal }) => {
      const file = attachments.get(chatId, name);
      const path = attachments.pathOf(file);
      if (isImage(file)) return { text: name, picture: attachments.read(file) };
      if (picture && isPdf(file)) {
        const drawn = await readPdf(path, { picture: page }, signal);
        return { text: `Page ${page} of ${drawn.pages}`, picture: Buffer.from(drawn.picture!) };
      }
      const wanted = wordsOf(words);
      const from = wanted.length > 0 ? 1 : page;
      const most = wanted.length > 0 ? Infinity : MAX_READ_LENGTH;
      const { pages, texts } = isPdf(file)
        ? await readPdf(path, { from, most }, signal)
        : pagesOf(attachments.read(file).toString(), from);
      return wanted.length > 0 ? describeFound(texts!, wanted) : describePages(texts!, from, pages);
    },
    true,
  );
}

/** Cuts a text at the ends of lines, if they aren't too long. */
function pagesOf(text: string, from: number): { pages: number; texts: string[] } {
  const all: string[] = [];
  for (let start = 0; start < text.length || start === 0; ) {
    const end = start + PAGE_LENGTH;
    const lineEnd = end < text.length ? text.lastIndexOf("\n", end - 1) + 1 : end;
    const next = lineEnd > start ? lineEnd : end;
    all.push(text.slice(start, next).toWellFormed());
    start = next;
  }
  if (from > all.length) throw new Error(`There are only ${all.length} pages`);
  return { pages: all.length, texts: all.slice(from - 1) };
}

function describePages(texts: string[], from: number, pages: number): string {
  const shown: string[] = [];
  let left = MAX_READ_LENGTH;
  for (const text of texts) {
    if (shown.length > 0 && text.length > left) break;
    const rest = text.length > left ? "\n(rest left out)" : "";
    shown.push(text.slice(0, left).toWellFormed() + rest);
    left -= text.length;
  }
  const last = from + shown.length - 1;
  const more = last < pages ? `. Go on with page ${last + 1}` : "";
  const all = shown.map((text, index) => `[page ${from + index}]\n${text || "(no text, so look at it with picture)"}`);
  return [`(page ${from} to ${last} of ${pages}${more})`, ...all].join("\n");
}

function describeFound(texts: string[], wanted: string[]): string {
  const found = texts.flatMap((text, index) => {
    const normalized = normalize(text);
    if (!wanted.every((word) => normalized.includes(word))) return [];
    const line = text.split("\n").find((line) => normalize(line).includes(wanted[0]!)) ?? "";
    return `[page ${index + 1}] ${excerptOf(line, wanted[0]!)}`;
  });
  if (found.length === 0) return "Nothing found";
  const more = found.length - MAX_FOUND;
  return [...found.slice(0, MAX_FOUND), ...(more > 0 ? [`(and ${more} more pages)`] : [])].join("\n");
}

/** What stands around a word in a long line */
function excerptOf(line: string, word: string): string {
  const start = Math.max(0, normalize(line).indexOf(word) - EXCERPT_LENGTH / 2);
  return line.slice(start, start + EXCERPT_LENGTH).toWellFormed().trim();
}
