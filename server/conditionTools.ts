import { z } from "zod";
import type { Condition } from "../shared/conditions.ts";
import type { Agent } from "./agent.ts";
import { describeConditions } from "./conditions.ts";
import type { Tool } from "./engine.ts";
import { tool } from "./tool.ts";

/** For whoever changes code. `self` is their id, null for tsukibito, and `others` whom they can ask */
export function conditionTool(agent: Agent, self: string | null, others: string[]): Tool {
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
      const named = conditions.map(({ from, ...condition }) => ({ ...condition, from: toFrom(from) }));
      const { id, conditions: all } = agent.conditions.name(chatId, named);
      const dropped = all.filter(({ dropped }) => dropped).map(({ what }) => what);
      const gone = dropped.length > 0 ? `\nThe user doesn't want: ${dropped.join("; ")}` : "";
      // The log lets ToolEvents show them in the conversation.
      return { text: `The user sees them. Go on without waiting. ${describeConditions(all)}${gone}`, log: id };
    },
  );
}
