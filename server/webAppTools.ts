import { existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Agent } from "./agent.ts";
import type { Tool, ToolOutput } from "./engine.ts";
import type { Repository } from "./repositoryAddress.ts";
import { whatCommandsSee, type Workspace } from "./sandbox.ts";
import { tool } from "./tool.ts";
import type { Look } from "./webApps.ts";

const MOST_STEPS = 20;

/** Tools to try the web app of a repository. There are none without the browser of the desktop app. */
export function webAppTools(agent: Agent, repositories: Repository[], workspace: Workspace): Tool[] {
  const { webApps } = agent;
  if (!webApps) return [];
  return [
    tool(
      "start_web_app",
      "Start the server of a web app in your copy, and open the app in a browser to try your change. Returns the page as text",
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
        const look = await webApps.start(chatId, { name, command, path, directory, visible, confirm, signal });
        if (!look) return "The user declined";
        // The log lets ToolEvents show it in the conversation.
        return { text: look.text, log: JSON.stringify({ webApp: name }) };
      },
      true,
    ),
    tool(
      "use_web_app",
      "Do something on the page that start_web_app has opened. The user can take it over in between. Returns the page as it is then, and new errors",
      z.strictObject({
        steps: z
          .array(z.string())
          .max(MOST_STEPS)
          .default([])
          .describe("One after another: press 12, type 12 some text (replaces what is there, or picks an option), key Enter, open /orders, wait Total (until the page says that), width 390 (or full). 12 is a number in the page. press also takes a text"),
        part: z.int().min(1).optional().describe("Of a long page"),
        picture: z.boolean().optional().describe("Only if you have to see what it looks like"),
      }),
      async (wanted, { chatId, signal }) => toOutput(await webApps.use(chatId, { ...wanted, signal })),
      true,
    ),
  ];
}

const toOutput = ({ text, picture }: Look): ToolOutput => (picture ? { text, picture } : text);
