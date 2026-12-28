import { z } from "zod";
import type { Agent } from "./agent.ts";
import type { Tool } from "./engine.ts";
import { tool } from "./tool.ts";

const BEGINNING =
  "begin by itself whenever someone who works on the repository comments on its pull requests, or stop that. The user has to agree";

/** For whoever opens pull requests in a request */
export function pullRequestTools(agent: Agent): Tool[] {
  return [
    tool(
      "read_feedback",
      "Read what is new on the pull requests of this request: logs of failed checks, reviews and comments",
      z.strictObject({ again: z.boolean().optional().describe("Also what you have read before") }),
      ({ again }, { chatId }) => agent.pullRequests.read(chatId, again ? "all" : "new"),
    ),
    tool(
      "begin_on_comments",
      `Have this request ${BEGINNING}`,
      z.strictObject({ on: z.boolean() }),
      ({ on }, { chatId }) => switchOver(agent, { request: chatId, on }, chatId),
      true,
    ),
  ];
}

/** For tsukibito, about a request to an expert */
export function commentsTool(agent: Agent): Tool {
  return tool(
    "begin_on_comments",
    `Have the expert of a request ${BEGINNING}`,
    z.strictObject({ request: z.string().describe("Id of the request"), on: z.boolean() }),
    (choice, { chatId }) => switchOver(agent, choice, chatId),
    true,
  );
}

async function switchOver(agent: Agent, { request, on }: { request: string; on: boolean }, chatId: string): Promise<string> {
  const question = agent.askAboutComments(request);
  if (on && !(await agent.confirm(chatId, question))) return "The user declined";
  agent.beginOnComments(request, on);
  return on ? "Switched on. The app looks at the pull requests every few minutes" : "Switched off";
}
