// 在庫を答えるだけの、標準入出力で話すMCPサーバー。
import { createInterface } from "node:readline";

const tool = {
  name: "stock",
  description: "品物の在庫を調べる",
  inputSchema: { type: "object", properties: { item: { type: "string" } }, required: ["item"] },
};

/** 使わないツール。環境変数OTHERSの数だけ増える */
const others = Array.from({ length: Number(process.env.OTHERS ?? 0) }, (_, index) => ({
  ...tool,
  name: `other${index}`,
  description: "使わないツール",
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
      const text = `${params.arguments.item}は3個 (${process.env.SHOP})`.repeat(Number(process.env.REPEAT ?? 1));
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
