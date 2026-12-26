import {
  defineTool,
  type Tool,
  type ToolInvocation,
  type ToolResultObject,
} from "@github/copilot-sdk";
import { z } from "zod";
import { defineGraph } from "../shared/graph.ts";
import type { Agent } from "./agent.ts";
import { draftFiles, draftSchema } from "./experts.ts";
import { describeGraph, downloadCsv, graphSchema } from "./graphs.ts";

const MAX_FOUND = 10;
const MAX_TEXT_LENGTH = 6000;

type ToolOutput = string | ToolResultObject;

const askSchema = z.strictObject({
  expert: z.string().describe("Expert id"),
  title: z
    .string()
    .min(1)
    .describe("Short title for the list of requests. When continuing a request, its title"),
  message: z
    .string()
    .min(1)
    .describe("What to do. The expert can't see this conversation, so include all the background"),
  request: z.string().optional().describe("Id of the earlier request, to continue it"),
});

/** Tools that only tsukibito has */
export function managerTools(agent: Agent): Tool[] {
  return [
    tool(
      "ask_expert",
      "Ask an expert to do some work and wait for the reply. Each request is a separate conversation",
      askSchema,
      (request, { sessionId, toolCallId, signal }) =>
        agent.askExpert(request, { chatId: sessionId, callId: toolCallId }, signal),
    ),
    tool(
      "save_expert",
      "Create the folder of a new expert. The user reviews the content and it is saved only if they agree",
      draftSchema,
      async (draft, { sessionId }) => {
        agent.experts.check(draft);
        const files = draftFiles(draft);
        const allowed = await agent.confirm(sessionId, {
          kind: "expert",
          name: draft.name,
          content: files.map(({ path, content }) => `■ ${path}\n${content}`).join("\n"),
        });
        if (!allowed) return "The user declined. Ask what to change";
        agent.experts.add(draft.id, files);
        return `Created. You can ask "${draft.id}" with ask_expert`;
      },
    ),
    graphTool(agent),
    ...requestTools(agent),
  ];
}

export function expertTools(agent: Agent, expert: string): Tool[] {
  return [
    tool(
      "finish_request",
      "Mark the current request as done and leave a conclusion for the list of requests",
      z.strictObject({
        conclusion: z.string().min(1).describe("One line, in the user's language"),
      }),
      ({ conclusion }, { sessionId }) => {
        agent.finishRequest(sessionId, conclusion);
        return "Marked as done";
      },
    ),
    graphTool(agent),
    ...requestTools(agent, expert),
  ];
}

function graphTool(agent: Agent): Tool {
  /** Data that could not be drawn yet, so that another try doesn't ask the user again */
  let pending: { url: string; csv: string } | null = null;

  return tool(
    "draw_graph",
    "Show the user a line chart. Pass the address of the data, not the numbers: the app reads it and returns a summary. Daily exchange rates: https://api.frankfurter.dev/v2/rates?from=2025-01-31&base=USD&quotes=JPY",
    graphSchema,
    async ({ title: _, url, csv, ...options }, { sessionId, signal }) => {
      if (url && pending?.url !== url) {
        const allow = ({ href, hostname }: URL) =>
          agent.confirm(sessionId, { kind: "page", url: href, site: hostname });
        const downloaded = await downloadCsv(url, allow, signal);
        if (downloaded === null) return "The user declined to open the address";
        pending = { url, csv: downloaded };
      }
      const data = url ? pending!.csv : csv;
      if (!data) return "Failed: Give either url or csv";

      const definition = await defineGraph({ ...options, csv: data });
      pending = null;
      return {
        textResultForLlm: describeGraph(definition),
        resultType: "success",
        // The model doesn't get this part. See eventTranslator.
        sessionLog: data,
      };
    },
  );
}

/** Tools to look into past requests, limited to those of `expert` if given. */
function requestTools(agent: Agent, expert?: string): Tool[] {
  return [
    tool(
      "find_requests",
      "Find past requests to experts and their conclusions, newest first",
      z.strictObject({
        words: z
          .string()
          .describe("Words that must all appear, separated by spaces. Empty for the latest requests"),
      }),
      async ({ words }, { sessionId }) => {
        const chats = await agent.chats(words);
        const found = chats
          .filter(({ id, request }) => request && id !== sessionId)
          .filter(({ request }) => !expert || request!.expert === expert)
          .slice(0, MAX_FOUND)
          .map(({ id, title, updatedAt, excerpt, request }) => {
            const { expert, state, conclusion } = request!;
            return { id, expert, title, updatedAt, state, conclusion, excerpt };
          });
        return found.length > 0 ? JSON.stringify(found) : "Nothing found";
      },
    ),
    tool(
      "read_request",
      "Read the conversation of a past request, for when its conclusion is not enough",
      z.strictObject({ id: z.string() }),
      async ({ id }) => {
        const record = agent.requests.get(id);
        if (!record || (expert && record.expert !== expert)) throw new Error("No such request");
        const messages = await agent.history.read(id);
        const text = messages
          .map((message) => `[${message.role === "user" ? "request" : "reply"}]\n${message.text}`)
          .join("\n\n");
        // The conclusion is at the end, so cut from the front.
        return text.length > MAX_TEXT_LENGTH
          ? `(beginning left out)\n${text.slice(-MAX_TEXT_LENGTH)}`
          : text;
      },
    ),
  ];
}

function tool<T extends z.ZodType>(
  name: string,
  description: string,
  parameters: T,
  run: (input: z.infer<T>, invocation: ToolInvocation) => Promise<ToolOutput> | ToolOutput,
): Tool {
  return defineTool(name, {
    description,
    parameters: z.toJSONSchema(parameters, { io: "input" }),
    // Tools that need the user's consent ask for it themselves.
    skipPermission: true,
    defer: "never",
    handler: async (input, invocation) => {
      const parsed = parameters.safeParse(input);
      if (!parsed.success) return `Failed: ${z.prettifyError(parsed.error)}`;
      try {
        return await run(parsed.data, invocation);
      } catch (error) {
        // If this throws, the SDK doesn't tell the model why.
        return `Failed: ${(error as Error).message}`;
      }
    },
  }) as Tool;
}
