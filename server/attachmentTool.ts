import { z } from "zod";
import type { Agent } from "./agent.ts";
import { withAttached } from "./appMessages.ts";
import { isImage, isPdf } from "./attachments.ts";
import type { Tool, ToolCall, ToolOutput } from "./engine.ts";
import { pageSchema, pictureSchema, readPaged, type Wanted } from "./pagedReading.ts";
import { tool } from "./tool.ts";

/** The name that messages with files give the model */
export const READ_ATTACHMENT = "read_attachment";

/** Opens what the user has attached. An agent that can't open files needs it for all of them, the others for PDFs. */
export function attachmentTool(agent: Agent): Tool {
  return tool(
    READ_ATTACHMENT,
    "Read an attached file, from a page on or only what contains some words",
    z.strictObject({
      name: z.string(),
      page: pageSchema,
      words: z.string().optional().describe("Finds the pages that contain all of them, separated by spaces"),
      picture: pictureSchema.describe(
        "Shows the page of a PDF as it looks. For charts, scans and tables, whose empty cells the text leaves out",
      ),
    }),
    ({ name, ...wanted }, call) => readAttachment(agent, name, wanted, call),
    true,
  );
}

/** Opens a file that is attached to a conversation, or to another one in its project. */
export async function readAttachment(
  agent: Agent,
  name: string,
  wanted: Wanted,
  { chatId, signal }: Pick<ToolCall, "chatId" | "signal">,
): Promise<ToolOutput> {
  const { file, ...found } = await agent.takeFile(chatId, name);
  // From another conversation, it can have another name here, and whoever can open files doesn't know its path.
  const about = name === file.name ? "" : `${withAttached("", [found])}\n`;
  if (isImage(file)) return { text: about || name, picture: agent.attachments.read(file) };
  const read = await readPaged(agent.attachments.pathOf(file), isPdf(file), wanted, signal);
  return typeof read === "string" ? about + read : { ...read, text: about + read.text };
}
