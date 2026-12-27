import { appendFileSync } from "node:fs";

const tool = {
  name: "stock",
  description: "Look up the stock of an item",
  inputSchema: { type: "object", properties: { item: { type: "string" } }, required: ["item"] },
};

/** Tools that are never used, as many as the variable OTHERS says */
const others = Array.from({ length: Number(process.env.OTHERS ?? 0) }, (_, index) => ({
  ...tool,
  name: `other${index}`,
  description: "Not used",
}));

type Request = { method: string; params: { protocolVersion: string; arguments: { item: string } } };

/** What an MCP server answers that only knows the stock of items. `name` is what its tool is called. */
export function answerMcp({ method, params }: Request, name = tool.name): object {
  switch (method) {
    case "initialize":
      return {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "fake", version: "1" },
      };
    case "tools/list":
      return { tools: [{ ...tool, name }, ...others] };
    case "tools/call": {
      const { SHOP, REPEAT = 1, CALL_LOG } = process.env;
      if (CALL_LOG) appendFileSync(CALL_LOG, `${params.arguments.item}\n`);
      if (params.arguments.item === "broken") {
        return { content: [{ type: "text", text: `broken: ${SHOP}` }], isError: true };
      }
      const text = `3 ${params.arguments.item} (${SHOP})`.repeat(Number(REPEAT));
      return { content: [{ type: "text", text }] };
    }
    default:
      return {};
  }
}
