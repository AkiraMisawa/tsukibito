import { z } from "zod";
import type { PublishedChange } from "../shared/chat.ts";
import type { Agent } from "./agent.ts";
import { findingFields, listChecks, requireAnswers, toChecks, withAnswers } from "./answers.ts";
import { shorten } from "./difference.ts";
import type { Tool } from "./engine.ts";
import { addressIn, openPullRequest } from "./pullRequests.ts";
import { placeOf, type Repository } from "./repositoryAddress.ts";
import { readRules } from "./repositoryRules.ts";
import { tool } from "./tool.ts";

/** Tools to change the code of repositories. `workspace` names the folder with the copies. */
export function repositoryTools(agent: Agent, repositories: Repository[], workspace: string): Tool[] {
  const { repositories: copies } = agent;
  const names = z.enum(repositories.map(({ name }) => name));
  const checksFor = ({ address }: Repository) => toChecks(agent.standards.forRepository(address));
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
        const { reviews, rules, documents, linters } = await readRules(copies, repository, {
          commit: `refs/remotes/origin/${base}`,
          changed: [""],
        });
        const toRead = [...rules, ...reviews.map(({ path }) => path)];
        return [
          `Folder: ${directory}`,
          `Branch: ${base}`,
          ...(toRead.length > 0 ? [`Read first, and keep to it: ${toRead.join(", ")}`] : []),
          ...(documents.length > 0 ? [`Design and guidelines: ${documents.join(", ")}`] : []),
          ...(linters.length > 0 ? [`Settings of linters and the like, to run before propose_change: ${linters.join(", ")}`] : []),
          `# Standards of the user\nKeep to them from the start. propose_change needs an answer to every line.\n${listChecks(checksFor(repository))}`,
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
        ...findingFields,
      }),
      async (input, { chatId }) => {
        const { repository: name, title, description, branch: words, structure, standards } = input;
        const repository = find(name);
        const { base, branch: before, files, tree } = await copies.change(workspace, repository);
        if (files.length === 0) return "Failed: Nothing has changed";
        await agent.secrets.checkLeaving(chatId, name, [title, description], files);
        const checks = withAnswers(checksFor(repository), standards);
        requireAnswers(structure, checks);

        const branch = before ?? `tsukibito/${words}-${workspace}`;
        const again = before !== null;
        const { address } = repository;
        const about = { repository: name, place: placeOf(address), title, description, branch, base, again };
        const findings = { structure: structure!, checks };
        const unasked = agent.mayPublish(address);
        if (!(await agent.confirm(chatId, { kind: "change", ...about, ...findings, files: files.map(shorten) }))) {
          return "The user declined. Ask what to change";
        }
        const message = `${title}\n\n${description}`;
        const answer = await copies.publish(workspace, repository, { tree, branch, message });
        const published = { repository: name, branch, ...(unasked && { unasked: findings }) };
        const note = unasked ? " The user wasn't asked, because they allow that for this repository" : "";
        try {
          const draft = { address, branch, base, title, description };
          const { number, html_url: url } = await openPullRequest(draft, { program: copies.program });
          agent.pullRequests.add(chatId, { address, repository: name, number, title, url });
          return report(`Published. Pull request: ${url}${note}`, title, { ...published, url, opened: true });
        } catch (error) {
          const url = addressIn(answer);
          const next = url ? `The user can open it at ${url}` : "The user has to open it";
          const text = `Published the branch ${branch}, but without a pull request: ${(error as Error).message}. ${next}${note}`;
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
