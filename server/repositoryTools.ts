import { existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { PublishedChange } from "../shared/chat.ts";
import type { Agent } from "./agent.ts";
import type { Tool } from "./engine.ts";
import { openPullRequest } from "./pullRequests.ts";
import type { Repository } from "./repositoryAddress.ts";
import { tool } from "./tool.ts";

/** Files with rules for whoever changes the code */
const RULES = ["AGENTS.md", "CLAUDE.md", ".github/copilot-instructions.md"];

/** Tools to change the code of repositories. `workspace` names the folder with the copies. */
export function repositoryTools(agent: Agent, repositories: Repository[], workspace: string): Tool[] {
  const { repositories: copies } = agent;
  const names = z.enum(repositories.map(({ name }) => name));
  const find = (name: string) => repositories.find((repository) => repository.name === name)!;

  return [
    tool(
      "open_repository",
      "Get a copy of a repository for this request, at the latest commit. Returns its folder",
      z.strictObject({ repository: names }),
      async ({ repository: name }, { chatId }) => {
        const repository = find(name);
        if (!copies.isKnown(repository)) {
          const { address } = repository;
          const allowed = await agent.confirm(chatId, { kind: "repository", address });
          if (!allowed) return "The user declined";
        }
        const { directory, base } = await copies.open(workspace, repository);
        const rules = RULES.filter((file) => existsSync(join(directory, file)));
        return [
          `Folder: ${directory}`,
          `Branch: ${base}`,
          ...(rules.length > 0 ? [`Read first, and keep to it: ${rules.join(", ")}`] : []),
        ].join("\n");
      },
    ),
    tool(
      "propose_change",
      "Show the user everything you changed in a copy. If they agree, it is published as a pull request, or added to the one of this request",
      z.strictObject({
        repository: names,
        title: z.string().min(1).describe("What the change does, in one line. After the first time, only what is new"),
        description: z
          .string()
          .min(1)
          .describe("For the reviewers, in Markdown: why, what to look at and how it was tested"),
        branch: z
          .string()
          .regex(/^[a-z0-9][a-z0-9-]{0,40}$/, "Use lowercase letters, digits and hyphens")
          .describe("Two or three words that name the branch, such as fix-rounding"),
      }),
      async ({ repository: name, title, description, branch: words }, { chatId }) => {
        const repository = find(name);
        const { base, branch: before, files, tree } = await copies.change(workspace, repository);
        if (files.length === 0) return "Failed: Nothing has changed";

        const branch = before ?? `tsukibito/${words}-${workspace}`;
        const again = before !== null;
        const proposal = { repository: name, title, description, branch, base, again, files };
        if (!(await agent.confirm(chatId, { kind: "change", ...proposal }))) {
          return "The user declined. Ask what to change";
        }
        const message = `${title}\n\n${description}`;
        const answer = await copies.publish(workspace, repository, { tree, branch, message });
        const published = { repository: name, branch };
        try {
          const { address } = repository;
          const draft = { address, branch, base, title, description };
          const { number, html_url: url } = await openPullRequest(draft, copies.program);
          agent.pullRequests.add(chatId, { address, repository: name, number, url });
          return report(`Published. Pull request: ${url}`, title, { ...published, url, opened: true });
        } catch (error) {
          // GitHub and others name an address when a new branch is pushed.
          const url = /^remote:\s*(https?:\/\/\S+)/m.exec(answer)?.[1] ?? null;
          const next = url ? `The user can open it at ${url}` : "The user has to open it";
          const text = `Published the branch ${branch}, but without a pull request: ${(error as Error).message}. ${next}`;
          return report(text, title, { ...published, url, opened: false });
        }
      },
    ),
  ];
}

/** The log lets ToolEvents show the change in the conversation. */
function report(text: string, title: string, change: PublishedChange) {
  return { text, log: JSON.stringify({ title, change }) };
}
