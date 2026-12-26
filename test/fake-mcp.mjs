// An MCP server over stdio that only knows the stock of items.
import { createInterface } from "node:readline";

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

function answer({ method, params }) {
  switch (method) {
    case "initialize":
      return {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "fake", version: "1" },
      };
    case "tools/list":
      return { tools: [tool, ...others] };
    case "tools/call": {
      const text = `3 ${params.arguments.item} (${process.env.SHOP})`.repeat(Number(process.env.REPEAT ?? 1));
      return { content: [{ type: "text", text }] };
    }
    default:
      return {};
  }
}

for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line);
  if (request.id === undefined) continue;
  const response = { jsonrpc: "2.0", id: request.id, result: answer(request) };
  process.stdout.write(`${JSON.stringify(response)}\n`);
}
