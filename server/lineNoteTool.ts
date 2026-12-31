import { z } from "zod";
import type { Agent } from "./agent.ts";
import type { Tool } from "./engine.ts";
import { tool } from "./tool.ts";

/** For whoever changes code */
export function lineNoteTool(agent: Agent): Tool {
  return tool(
    "answer_note",
    "Answer each note of the user on lines, once you have changed what it asks for or decided not to",
    z.strictObject({
      id: z.number(),
      changed: z.boolean(),
      said: z.string().trim().min(1).describe("In a sentence what, or why not"),
    }),
    ({ id, ...answer }, { chatId }) => agent.lineNotes.answer(chatId, id, answer),
  );
}
