import { z } from "zod";
import type { Tool, ToolCall, ToolOutput } from "./engine.ts";

/** Defines a tool that checks its input and tells the model what went wrong. */
export function tool<T extends z.ZodObject>(
  name: string,
  description: string,
  parameters: T,
  run: (input: z.infer<T>, call: ToolCall) => Promise<ToolOutput> | ToolOutput,
  /** See `Tool` */
  rare = false,
): Tool {
  return {
    ...{ name, description, parameters, rare },
    run: async (input, call) => {
      const parsed = parameters.safeParse(input);
      if (!parsed.success) return `Failed: ${z.prettifyError(parsed.error)}`;
      try {
        return await run(parsed.data, call);
      } catch (error) {
        return `Failed: ${(error as Error).message}`;
      }
    },
  };
}
