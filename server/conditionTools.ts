import { isAbsolute } from "node:path";
import { z } from "zod";
import type { Condition } from "../shared/conditions.ts";
import type { Agent } from "./agent.ts";
import { describeConditions, describeOpen } from "./conditions.ts";
import type { Tool } from "./engine.ts";
import { keepEvidence } from "./evidence.ts";
import { expandHome } from "./files.ts";
import { tool } from "./tool.ts";
import { pictureSchema } from "./trials.ts";

/**
 * For whoever changes code. `self` is their id, null for tsukibito, and `others` whom they can ask.
 * `inCharge` is false for those who only help, since they don't ask the user.
 */
export function conditionTools(agent: Agent, self: string | null, others: string[], inCharge: boolean): Tool[] {
  return [nameTool(agent, self, others), verifyTool(agent), ...(inCharge ? [askTool(agent)] : [])];
}

function nameTool(agent: Agent, self: string | null, others: string[]): Tool {
  function toFrom(from: string): Condition["from"] {
    if (from === "user") return { user: true };
    if (from !== "you" && !others.includes(from)) throw new Error(`from: "${from}" is neither user nor you nor the id of an expert`);
    return { expert: from === "you" ? self : from };
  }

  return tool(
    "name_conditions",
    "Show the user what has to hold before your work counts as done. Again for more, or with the same what to change how. Only the user drops one",
    z.strictObject({
      conditions: z
        .array(
          z.strictObject({
            what: z.string().trim().min(1).describe("In one line, in the user's language"),
            how: z.string().trim().min(1).describe("How you will verify it"),
            from: z.string().describe("Whose idea it is: user, you, or id of an expert"),
          }),
        )
        .min(1),
    }),
    ({ conditions }, { chatId }) => {
      const named = conditions.map(({ from, how, ...condition }) => {
        return { ...condition, how, ...(agent.isUsersWay(chatId, how) && { isUsersWay: true }), from: toFrom(from) };
      });
      const { id, conditions: all } = agent.conditions.name(chatId, named);
      const dropped = all.filter(({ dropped }) => dropped).map(({ what }) => what);
      const gone = dropped.length > 0 ? `\nThe user doesn't want: ${dropped.join("; ")}` : "";
      // The log lets ToolEvents show them in the conversation.
      return { text: `The user sees them. Go on without waiting. ${describeConditions(all)}${gone}`, log: id };
    },
  );
}

function verifyTool(agent: Agent): Tool {
  return tool(
    "verify_condition",
    "Show the user whether a condition holds, by what you ran or saw after your last change",
    z.strictObject({
      condition: z.string().describe("Its what"),
      holds: z.boolean(),
      said: z.string().trim().min(1).describe("What came out, in a few words with numbers, in the user's language"),
      commands: z.array(z.string().trim().min(1)).optional().describe("Just as you ran them. The app has the outputs, and shows Markdown tables in them as such. If it holds, each ended well"),
      pictures: z.array(pictureSchema).optional(),
    }),
    async ({ condition: what, holds, said, commands = [], pictures = [] }, { chatId }) => {
      const { id } = agent.conditions.find(chatId, what);
      const evidence = await keepEvidence(agent, chatId, { holds, said, commands, pictures });
      const all = agent.conditions.addEvidence(chatId, id, evidence);
      return holds ? describeOpen(all) : `Find the cause and correct it, not the condition. ${describeOpen(all)}`;
    },
  );
}

function askTool(agent: Agent): Tool {
  const text = () => z.string().trim().min(1);
  return tool(
    "ask_about_conditions",
    "Let the user decide about conditions that you can't verify in any way: open what is missing, look themselves, or drop them",
    z.strictObject({
      conditions: z.array(z.string()).min(1).describe("Their what, for one reason"),
      why: text().describe("What is in the way, in the user's language"),
      tried: z.array(text()).min(1).describe("What came of each other attempt"),
      look: text().optional().describe("Where the user can look, and for what"),
      needs: text().optional().describe("Site or full path of the folder that your commands would need"),
    }),
    async ({ conditions, needs: target, ...about }, { chatId }) => {
      const kind = target && isAbsolute(expandHome(target)) ? "folder" : "site";
      await agent.askAbout(chatId, conditions, { ...about, ...(target && { needs: { kind, target } }) });
      return "The user has it on a card, so don't repeat it. End your reply: say that the work isn't done, and what is";
    },
  );
}
