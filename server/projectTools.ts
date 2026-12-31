import { resolve } from "node:path";
import { z } from "zod";
import { localDay } from "../shared/days.ts";
import { isDiagram } from "../shared/diagram.ts";
import { ATTACHED } from "../shared/projects.ts";
import { isDeck } from "../shared/slides.ts";
import { normalize, wordsOf } from "../shared/words.ts";
import type { Agent } from "./agent.ts";
import { binaryType, PDF } from "./attachments.ts";
import { readAttachment } from "./attachmentTool.ts";
import { noteDiagram } from "./diagrams.ts";
import type { Tool, ToolCall, ToolOutput } from "./engine.ts";
import { noteFigures } from "./figures.ts";
import { originOf, readTable } from "./origins.ts";
import { pageSchema, pictureSchema, readPaged } from "./pagedReading.ts";
import { isPage, limitsOf } from "./pages.ts";
import { fileLines } from "./projectNews.ts";
import type { Keeping, ProjectProfile } from "./projects.ts";
import { refuseMark } from "./secretGuard.ts";
import { noteSlides } from "./slides.ts";
import {
  correctSpreadsheet,
  isSpreadsheet,
  readSpreadsheet,
  writeSpreadsheet,
  type Sources,
} from "./spreadsheets.ts";
import { tool } from "./tool.ts";

const MAX_READ_LENGTH = 20_000;
/** What the user can attach to a message, too */
const MAX_PICTURE_BYTES = 10 * 1024 * 1024;
const MAX_LISTED = { memory: 60, files: 30 };
const MAX_ATTACHED = 30;

const keepSchema = z.strictObject({
  kind: z.enum(["memory", "files"]),
  name: z.string().describe("Such as tolerance.md or gaps.xlsx. In the memory always .md"),
  content: z
    .string()
    .optional()
    .describe(
      "The whole file, in the user's language. Begin Markdown with a heading. In it, ![Title](gaps.csv) shows a file as a table, ![Title](run.diagram) a diagram and ![Title](gaps.csv?x=Day&y=HPL,RTPL) a chart, also with &by=, &bars, &points, &extremes or ?sheet=. Don't repeat its numbers. For .xlsx, CSV with formulas, which can end with a format: =B2/C2 {0.0%}. A page to try things out is .html with everything in it. Slides are .slides: Markdown with # for the cover, ## and its message in a sentence for each slide, ### for columns, figures as above and > for speaker notes. The app places it all. A diagram of a system is .diagram, which the app draws: # Title, then each stage (stage Compute, or stage People, outside) with its indented parts (loader Loader x2 | what it does | Python), then arrows (feed, books -> loader | what goes along), main feed loader worker for the way that matters most, chart worker run.csv?x=Time&y=Left. Empty to delete the file",
    ),
  replace: z.boolean().optional().describe("To replace a file of this name. Read it first"),
  part: z.string().optional().describe("To correct a file: the exact text in it that content replaces"),
});

const copySchema = keepSchema.extend({
  copy: z
    .string()
    .optional()
    .describe(
      "Path of a file to copy, instead of content. For a sheet with the rows of a CSV, content has only === Data: path ===. Formulas name its whole columns: Data!B:B",
    ),
});

type Keeper = {
  /** Expert id, or null for tsukibito */
  expert: string | null;
  /** The current folder of whoever works with files. Others have none to copy */
  directory?: string;
};

/**
 * Lets everybody who works on a project keep something in it. The user isn't asked: it reaches only
 * later work on the same project, which needs permission for everything else, and the user sees it.
 */
export function keepingTool(agent: Agent, { id }: ProjectProfile, { expert, directory }: Keeper): Tool {
  const { projects } = agent;

  async function save(keeping: Keeping, notes: string[] = []): Promise<ToolOutput> {
    const saved = projects.keep(id, keeping);
    const limits = isPage(saved.file) ? limitsOf(projects.read(id, saved.file) ?? "") : [];
    const note = isDiagram(saved.file) ? noteDiagram : isDeck(saved.file) ? noteSlides : noteFigures;
    const figures = await note(projects, id, saved.file);
    const text = [`Saved as ${saved.file}`, ...notes, ...limits, ...figures].join("\n");
    // The log lets ToolEvents show a result in the conversation. The memory is not for the user.
    return keeping.kind === "files" ? { text, log: JSON.stringify(saved) } : text;
  }

  /** Models write spreadsheets as text. What they don't change stays as it is, such as colours. */
  async function saveSpreadsheet(
    keeping: Omit<Keeping, "content">,
    content: string,
    read: Sources["read"],
    part?: string,
  ): Promise<ToolOutput> {
    const file = `${keeping.kind}/${keeping.name}`;
    const exists = projects.files(id).some((each) => each.file === file);
    if (!part && !(keeping.replace && exists)) {
      const { bytes, notes, origins } = await writeSpreadsheet(content, undefined, { origins: [], read });
      return save({ ...keeping, content: { bytes }, origins }, notes);
    }
    const former = projects.readBytes(id, file);
    const sources = { origins: projects.sheetOrigins(id, file), read };
    const { bytes, notes, origins } = part
      ? await correctSpreadsheet(former.bytes, part, content, sources)
      : await writeSpreadsheet(content, former.bytes, sources);
    const { updatedAt } = former;
    return save({ ...keeping, content: { bytes }, origins, replace: true, updatedAt }, notes);
  }

  async function change(input: z.infer<typeof copySchema>, chatId: string): Promise<ToolOutput> {
    const { kind, name, content, copy, part, replace = false } = input;
    const keeping = { kind, name, replace, chatId, expert };
    const find = async (place: string) => {
      const path = resolve(directory ?? "", place);
      await agent.checkReading(chatId, path);
      return path;
    };
    if (copy) {
      const origin = await originOf(await find(copy));
      return save({ ...keeping, content: { path: origin.path }, origins: [origin] });
    }
    if (content === undefined) throw new Error("Give the content");
    // Not in the schema, because the SDK of Copilot would add it to the description.
    if (part === "") throw new Error("part is empty. Give the text to replace, or leave part out");
    refuseMark(content);
    if (isSpreadsheet(name) && (content || part)) {
      return saveSpreadsheet(keeping, content, async (place) => readTable(await find(place)), part);
    }
    if (part) {
      const text = projects.replacePart(id, `${kind}/${name}`, part, content);
      return save({ ...keeping, content: { text }, replace: true });
    }
    if (content) return save({ ...keeping, content: { text: content } });
    projects.remove(id, `${kind}/${name}`);
    return "Deleted";
  }

  async function keep(input: z.infer<typeof copySchema>, { chatId }: ToolCall): Promise<ToolOutput> {
    const answer = await change(input, chatId);
    agent.noteOwnChange(chatId, `${input.kind}/${input.name}`);
    return answer;
  }

  const { wishes } = agent.diagrams();
  const description = `Keep something in the memory or files of this project${wishes && `. In diagrams, the user wants: ${wishes}`}`;
  return directory
    ? tool("save_to_project", description, copySchema, keep)
    : tool("save_to_project", description, keepSchema, keep);
}

/**
 * For tsukibito, which can't open files. Experts can, but not spreadsheets and PDFs, so for them it is `rare`.
 */
export function readingTool(agent: Agent, { id }: ProjectProfile, rare = false): Tool {
  const { projects } = agent;

  /** Names what was attached in the conversations of the project, with the title of each. */
  async function listAttached(wanted: string[]): Promise<string[]> {
    const files = agent.sentTo(id);
    if (files.length === 0) return [];
    const titles = new Map((await agent.chats()).map(({ id, title }) => [id, title]));
    const lines = files
      .map(({ file, attachedAt, chatId }) => {
        return `- ${file}: attached on ${localDay(new Date(attachedAt))} in "${titles.get(chatId) ?? "a new conversation"}"`;
      })
      .filter((line) => wanted.every((word) => normalize(line).includes(word)));
    const more = lines.length - MAX_ATTACHED;
    return more > 0 ? [...lines.slice(0, MAX_ATTACHED), `- and ${more} older ones in ${ATTACHED}`] : lines;
  }

  return tool(
    "read_from_project",
    "Read the memory, files and attachments of this project, also spreadsheets, PDFs, images. Without a file, lists them",
    z.strictObject({
      file: z.string().optional().describe("Such as memory/tolerance.md"),
      words: z.string().optional().describe("Only files, or pages of a PDF, with all of these words"),
      formulas: z.boolean().optional().describe("Of a spreadsheet, instead of their results. Needed to change it"),
      page: pageSchema.describe("Of a PDF"),
      picture: pictureSchema.describe("Shows that page as it looks"),
    }),
    async ({ file, words = "", formulas = false, page, picture }, call) => {
      if (!file) {
        const wanted = wordsOf(words);
        const found = projects.files(id).filter(({ file, kind }) => {
          const text = normalize(kind === "memory" ? `${file}\n${projects.read(id, file)}` : file);
          return wanted.every((word) => text.includes(word));
        });
        const lines = [...fileLines(found, MAX_LISTED), ...(await listAttached(wanted))];
        if (lines.length > 0) return lines.join("\n");
        return wanted.length > 0 ? "Nothing found" : "Nothing yet";
      }
      return readProjectFile(agent, id, file, { formulas, page, words, picture }, call);
    },
    rare,
  );
}

type FileWish = { formulas?: boolean; page?: number; words?: string; picture?: boolean };

/** What a file of a project holds, or what was attached in one of its conversations */
export async function readProjectFile(
  agent: Agent,
  id: string,
  file: string,
  { formulas = false, page, words = "", picture }: FileWish,
  call: Pick<ToolCall, "chatId" | "signal">,
): Promise<ToolOutput> {
  const { projects } = agent;
  if (file.startsWith(ATTACHED)) return readAttachment(agent, file, { page, words, picture }, call);
  const { bytes } = projects.readBytes(id, file);
  const mimeType = binaryType(bytes);
  if (mimeType === PDF) return readPaged(projects.locate(id, file), true, { page, words, picture }, call.signal);
  if (mimeType && bytes.length > MAX_PICTURE_BYTES) return "This image is too large";
  if (mimeType) return { text: file, picture: bytes };
  const text = isSpreadsheet(file)
    ? await readSpreadsheet(bytes, formulas, projects.sheetOrigins(id, file))
    : projects.read(id, file);
  if (text === null) return "This file isn't text";
  return cutText(text);
}

/** As much of a text as a model gets at once */
export const cutText = (text: string): string =>
  text.length > MAX_READ_LENGTH ? `${text.slice(0, MAX_READ_LENGTH)}\n(rest left out)` : text;
