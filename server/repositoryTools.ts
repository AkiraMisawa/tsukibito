import { z } from "zod";
import type { OpenedAccess, PublishedChange } from "../shared/chat.ts";
import { isUnverified } from "../shared/conditions.ts";
import type { Agent } from "./agent.ts";
import { findingFields, listChecks, requireAnswers, toChecks, withAnswers } from "./answers.ts";
import { shorten } from "./difference.ts";
import { listConditions } from "./conditionList.ts";
import { describeSentBack } from "./conditions.ts";
import type { Tool } from "./engine.ts";
import { lookAtConditions, ranFor, waysOf } from "./evidence.ts";
import { addressIn, openPullRequest } from "./pullRequests.ts";
import type { News } from "./repositories.ts";
import { placeOf, type Repository } from "./repositoryAddress.ts";
import { readRules } from "./repositoryRules.ts";
import { describeKnownWays } from "./knownWays.ts";
import { describeSolutions } from "./solutions.ts";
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
        const place = placeOf(repository.address);
        const { opened, problems } = await agent.openPrograms(chatId, directory, place);
        const commands = await agent.openAllowed(chatId, place);
        const text = [
          `Folder: ${directory}`,
          `Branch: ${base}`,
          ...(toRead.length > 0 ? [`Read first, and keep to it: ${toRead.join(", ")}`] : []),
          ...(documents.length > 0 ? [`Design and guidelines: ${documents.join(", ")}`] : []),
          ...(linters.length > 0 ? [`Settings of linters and the like, to run before propose_change: ${linters.join(", ")}`] : []),
          ...(problems.length > 0 ? [`When tried in a sandbox, these didn't start:\n${problems.join("\n")}`] : []),
          ...(commands.length > 0
            ? [`The user lets these leave the sandbox. Run them exactly like this, after cd to the folder:\n${commands.join("\n")}`]
            : []),
          ...describeSolutions(agent.solutions.for(place)),
          ...describeKnownWays(agent.knownWays.for(place)),
          `# Standards of the user\nKeep to them from the start. propose_change needs an answer to every line.\n${listChecks(checksFor(repository))}`,
        ].join("\n");
        return opened.length > 0 ? reportAccess(text, { kind: "programs", target: opened.join("\n") }) : text;
      },
    ),
    tool(
      "ask_for_access",
      "Get what the sandbox keeps from your commands, for what has failed and has no way inside it",
      z.strictObject({
        repository: names,
        kind: z.enum(["folder", "site", "command"]),
        target: z
          .string()
          .trim()
          .min(1)
          .describe("The full path of a folder or file, the name of a site, or a command in the copy to run outside of the sandbox"),
        reason: z.string().trim().min(1).describe("For the user, in a sentence: what failed, and what this is for"),
      }),
      async ({ repository: name, kind, target, reason }, { chatId }) => {
        const { text, granted } = await agent.askForAccess(chatId, { place: placeOf(find(name).address), kind, target, said: reason });
        // What the judge lets pass is in its record, as every other step.
        return granted?.by === "user" ? reportAccess(text, granted.access) : text;
      },
    ),
    tool(
      "update_copy",
      "Get into a copy what others have pushed since, for example to resolve the conflicts of your pull request. Commands can't fetch that",
      z.strictObject({ repository: names }),
      async ({ repository: name }, { chatId }) => {
        const isMerged = await agent.pullRequests.isMerged(chatId, name);
        const repository = find(name);
        const news = await copies.takeIn(workspace, repository, isMerged);
        if (news.branches.length > 0) agent.testRuns.takeIn(chatId, placeOf(repository.address));
        agent.pullRequests.settleConflicts(chatId, name);
        return describeNews(news);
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
          .describe("For the reviewers, in Markdown: why, and what to look at. The app adds the conditions"),
        in_its_language: z
          .array(z.strictObject({ condition: z.string().describe("Its what"), line: z.string().trim().min(1) }))
          .optional()
          .describe("Only if description is in another language: every condition, also dropped ones, with what came out"),
        branch: z
          .string()
          .regex(/^[a-z0-9][a-z0-9-]{0,40}$/, "Use lowercase letters, digits and hyphens")
          .describe("Two or three words that name the branch, such as fix-rounding"),
        ...findingFields,
        not_verified: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("For the user: what else matters and nobody has verified, and why"),
      }),
      async (input, { chatId }) => {
        const { repository: name, title, description, branch: words, structure, standards, not_verified: left, in_its_language: translated } = input;
        const repository = find(name);
        const { branch: before, files, tree, ...target } = await copies.change(workspace, repository);
        if (files.length === 0) return "Failed: Nothing has changed";
        if (!target.takesIn && (await agent.pullRequests.isMerged(chatId, name))) {
          return "Failed: Your last pull request is merged. Call update_copy, so that the next one shows only what is new";
        }
        await agent.secrets.checkLeaving(chatId, name, [title, description], files);
        const checks = withAnswers(checksFor(repository), standards);
        requireAnswers(structure, checks);

        const place = placeOf(repository.address);
        const paths = files.map(({ path }) => path);
        const verification = await lookAtConditions(agent, chatId, paths, left);
        const { conditions, dropped } = verification;
        const isOpen = isUnverified(verification);
        // If the user has dropped all of them, the expert has nothing left to verify.
        const canVerify = conditions.length > 0 || dropped.length === 0;
        if (isOpen && canVerify && agent.testRuns.sendsBack(chatId, place)) return describeSentBack(verification);

        const listed = listConditions(verification, translated);
        if (listed) await agent.secrets.checkLeaving(chatId, name, [listed]);

        if (!isOpen) agent.solutions.tested(chatId, place, ranFor(agent, conditions).map(({ command }) => command));

        await agent.noteChange(chatId, repository, files, verification);

        const branch = before ?? `tsukibito/${words}-${workspace}`;
        const again = before !== null;
        const { address } = repository;
        const about = { repository: name, place, title, description, ...(listed && { listed }), branch, again, ...target };
        const findings = { structure: structure!, checks, verification };
        const unasked = !isOpen && agent.mayPublish(address);
        const mayGoOn = await agent.confirm(chatId, { kind: "change", ...about, ...findings, files: files.map(shorten) });
        agent.testRuns.close(chatId, place);
        agent.unsolved.settle(chatId, place);
        if (!mayGoOn) return "The user declined. Ask what to change";
        agent.knownWays.used(chatId, place, waysOf(agent, conditions, name));
        const message = `${title}\n\n${description}`;
        const answer = await copies.publish(workspace, repository, { tree, branch, message }).catch((error: Error) => {
          throw new Error(`${error.message}\nIf others have pushed to this branch, call update_copy and propose the change again`);
        });
        const seen = { ...findings, conflicts: target.conflicts };
        const published = { repository: name, branch, ...(unasked && { unasked: seen }) };
        const note = unasked ? " The user wasn't asked, because they allow that for this repository" : "";
        try {
          const draft = { address, branch, base: target.base, title, description, conditions: listed };
          const { number, html_url: url, problem } = await openPullRequest(draft, { program: copies.program });
          agent.pullRequests.add(chatId, { address, repository: name, number, title, url });
          const old = problem ? `. Its description still has the conditions of the last change: ${problem}` : "";
          return report(`Published. Pull request: ${url}${old}${note}`, title, { ...published, url, opened: true });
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

function describeNews({ branches, conflicts, isPart, commit }: News): string {
  if (branches.length === 0) return "Others have pushed nothing new";
  return [
    `The copy now has what others have pushed to ${branches.join(" and ")}.`,
    `Run git reset -q ${commit} in it, so that git diff shows only what is yours.`,
    ...(conflicts.length > 0
      ? [
          "Resolve these conflicts:",
          ...conflicts,
          "In the files, what you have stands after <<<<<<<, and what others have after =======. Keep what both sides want, and take the marks out.",
          `A file without marks, such as a picture, is yours. git show ${commit}:<path> has the one of the others.`,
          ...(isPart ? ["Then call update_copy again: there can be more."] : []),
        ]
      : ["There are no conflicts."]),
    "Run the tests and verify the conditions again before you call propose_change: both can be right on their own and still not work together.",
  ].join("\n");
}

/** The log lets ToolEvents show the change in the conversation. */
function report(text: string, title: string, change: PublishedChange) {
  return { text, log: JSON.stringify({ title, change }) };
}

/** The same for what was opened */
function reportAccess(text: string, access: OpenedAccess) {
  return { text, log: JSON.stringify({ access }) };
}
