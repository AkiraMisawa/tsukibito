import { existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Question } from "../shared/chat.ts";
import type { Agent } from "./agent.ts";
import type { Tool } from "./engine.ts";
import type { Repository } from "./repositoryAddress.ts";
import { whatCommandsSee, type Workspace } from "./sandbox.ts";
import { tool } from "./tool.ts";
import { keepTrials, trialSchema } from "./trials.ts";

const MOST_STEPS = 20;

/** Starts the web app of a repository to try it. There is none without the browser of the desktop app. */
export function webAppTools(agent: Agent, repositories: Repository[], workspace: Workspace): Tool[] {
  const { browsers } = agent;
  if (!browsers) return [];
  return [
    tool(
      "start_web_app",
      "Start the server of a web app in your copy, and open the app in the browser of use_browser to try your change. Returns the page as text",
      z.strictObject({
        repository: z.enum(repositories.map(({ name }) => name)),
        command: z
          .string()
          .trim()
          .min(1)
          .describe("Runs in the copy and has to listen on 127.0.0.1 and $PORT, such as: npx vite --port $PORT. A second server that it needs gets $API_PORT. It reaches nothing else"),
        path: z.string().default("/").describe("The page to open, such as /orders"),
      }),
      async ({ repository: name, command, path }, { chatId, signal = new AbortController().signal }) => {
        const directory = join(workspace.directory, name);
        if (!existsSync(directory)) return "Failed: There is no copy yet. Call open_repository first";
        const visible = whatCommandsSee({ ...workspace, opened: agent.openedTo(chatId) });
        const confirm = () => agent.confirmCommand(chatId, directory, command);
        const look = await browsers.start(chatId, { name, command, path, directory, visible, confirm, signal });
        if (!look) return "The user declined";
        // The log lets ToolEvents show it in the conversation.
        return { text: look.text, log: JSON.stringify({ webApp: name }) };
      },
      true,
    ),
    tool(
      "show_trials",
      "List for the user what you have tried in your web app, with the picture of each moment. Call it once, after the last one",
      z.strictObject({ trials: z.array(trialSchema).min(1) }),
      ({ trials }, { chatId }) => ({
        text: "The user sees the list, so don't repeat it",
        log: JSON.stringify({ trials: keepTrials(agent, chatId, trials) }),
      }),
      true,
    ),
  ];
}

/** To use pages in the browser beside the conversation. Only the desktop app has it. */
export function browserTools(agent: Agent): Tool[] {
  const { browsers } = agent;
  if (!browsers) return [];
  return [
    tool(
      "use_browser",
      "Use web pages in a browser that the user sees and can take over, such as one that they want opened or have open, one behind a sign-in, or your web app. Returns the page as it is then. To only read a public page, fetching it costs less",
      z.strictObject({
        steps: z
          .array(z.string())
          .max(MOST_STEPS)
          .default([])
          .describe("None to look at the page that is open. One after another: open https://example.com (or /orders on the same site), press 12, type 12 some text (replaces what is there, or picks an option), key Enter, wait Total (until the page says that), width 390 (or full), tab 2, signin (asks the user to do it). 12 is a number in the page. press also takes a text. What changes something on a site can need the consent of the user, so take steps that belong together at once"),
        part: z.int().min(1).optional().describe("Of a long page"),
        picture: z.boolean().optional().describe("Only if you have to see what it looks like"),
      }),
      async (wanted, { chatId, signal }) => {
        const confirm = (question: Question) => agent.confirmStep(chatId, question);
        const { text, picture, site } = await browsers.use(chatId, { ...wanted, signal, confirm });
        // The log lets ToolEvents show it in the conversation.
        return { text, picture, log: site && JSON.stringify({ site }) };
      },
      true,
    ),
  ];
}
