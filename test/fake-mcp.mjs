// An MCP server over stdio.
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { answerMcp } from "./mcp-answers.ts";

for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line);
  if (request.id === undefined) continue;
  if (request.method === "tools/call") await sleep(Number(process.env.DELAY_MS ?? 0));
  const response = { jsonrpc: "2.0", id: request.id, result: answerMcp(request) };
  process.stdout.write(`${JSON.stringify(response)}\n`);
}
