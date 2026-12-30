import { z } from "zod";
import type { Agent } from "./agent.ts";
import type { Tool } from "./engine.ts";
import { tool } from "./tool.ts";

const BEGINNING = "as soon as its pull requests have failed checks, conflicts or comments of the team, or stop that";

/** For whoever opens pull requests in a request. None is rare, because the search for rare tools takes more room than they do. */
export function pullRequestTools(agent: Agent): Tool[] {
  return [
    tool(
      "read_feedback",
      "Read what is new on your pull requests: conflicts, logs of failed checks, reviews and comments",
      z.strictObject({ again: z.boolean().optional().describe("Also what you have read before") }),
      ({ again = false }, { chatId }) => agent.readFeedback(chatId, again),
    ),
    tool(
      "begin_on_comments",
      `Go on with this request by yourself ${BEGINNING}`,
      z.strictObject({ on: z.boolean() }),
      ({ on }, { chatId }) => switchOver(agent, { request: chatId, on }, chatId),
    ),
  ];
}

/** For tsukibito, about a request to an expert */
export function commentsTool(agent: Agent): Tool {
  return tool(
    "begin_on_comments",
    `Let the expert of a request go on by itself ${BEGINNING}`,
    z.strictObject({ request: z.string().describe("Id of the request"), on: z.boolean() }),
    ({ request, on }, { chatId }) => switchOver(agent, { request: agent.requests.idOf(request), on }, chatId),
    true,
  );
}

async function switchOver(agent: Agent, { request, on }: { request: string; on: boolean }, chatId: string): Promise<string> {
  const question = agent.askAboutComments(request);
  if (on && !(await agent.confirm(chatId, question))) return "The user declined";
  agent.beginOnComments(request, on);
  return on ? "Switched on. The app looks at the pull requests every few minutes" : "Switched off";
}
