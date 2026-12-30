import { z } from "zod";
import type { Agent } from "./agent.ts";
import { isImage, isPdf } from "./attachments.ts";
import type { Tool } from "./engine.ts";
import { pageSchema, pictureSchema, readPaged } from "./pagedReading.ts";
import { tool } from "./tool.ts";

/** The name that messages with files give the model */
export const READ_ATTACHMENT = "read_attachment";

/** Opens what the user has attached. An agent that can't open files needs it for all of them, the others for PDFs. */
export function attachmentTool({ attachments }: Agent): Tool {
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
    async ({ name, ...wanted }, { chatId, signal }) => {
      const file = attachments.get(chatId, name);
      if (isImage(file)) return { text: name, picture: attachments.read(file) };
      return readPaged(attachments.pathOf(file), isPdf(file), wanted, signal);
    },
    true,
  );
}
