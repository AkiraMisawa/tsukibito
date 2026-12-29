import { defineTool, type Tool as SdkTool } from "@microsoft/copilot-sdk";
import { z } from "zod";
import { binaryType } from "../attachments.ts";
import type { Tool } from "../engine.ts";

export function toSdkTool({ name, description, parameters, rare, run }: Tool): SdkTool {
  return defineTool(name, {
    description,
    parameters: z.toJSONSchema(parameters, { io: "input" }),
    // Tools of the app that need the user's consent ask for it themselves.
    skipPermission: true,
    defer: rare ? "auto" : "never",
    handler: async (input, { sessionId, toolCallId, signal }) => {
      const output = await run(input, { chatId: sessionId, callId: toolCallId, signal });
      if (typeof output === "string") return output;
      const { text, log, picture } = output;
      return {
        textResultForLlm: text,
        resultType: "success",
        sessionLog: log,
        ...(picture && {
          binaryResultsForLlm: [{ type: "image", mimeType: binaryType(picture)!, data: picture.toString("base64") }],
        }),
      };
    },
  }) as SdkTool;
}
