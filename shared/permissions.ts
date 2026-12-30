import type { Deed, Question } from "./chat.ts";
import { isUnverified } from "./conditions.ts";

/**
 * What the user can allow for good: to read a site by its address or in the browser beside the
 * conversation, the tools of an MCP server that only read, or changes to a repository. The others
 * are for commands that work on one repository: a folder that they can read, a site that they can
 * reach, and a command that runs outside of the sandbox.
 */
export const allowedKinds = ["site", "browser", "tools", "repository", "folder", "connection", "command"] as const;
export type AllowedKind = (typeof allowedKinds)[number];

/**
 * `target` is a site, for "site" also all sites below one such as "*.example.com", the name of a
 * server, the place of a repository, a path, or a whole command
 */
export type Target = {
  kind: AllowedKind;
  target: string;
  /** The place of the repository that it is for, with one of the kinds for commands */
  repository?: string;
};

/** Something that a model can judge in place of the user */
export type Step = Extract<Question, { kind: "page" | "browser" | "tool" | "command" | "network" | "folder" }>;

/** A step that the judge has decided about, and why */
export type Judged = {
  id: string;
  at: string;
  chatId: string;
  step: Step;
  reason: string;
  /**
   * Not set if it passed. The user can allow it while it is "open", which shows it below the reply,
   * and also when it is "skipped", because the agent has done something else since. It is "allowed" when
   * they have, "done" once it has then gone ahead, and "over" if they went on without it.
   */
  stopped?: "open" | "skipped" | "allowed" | "done" | "over";
};

/** The same as the settings show it. `title` is the one of the conversation, or null if it is gone */
export type ShownJudged = Judged & { title: string | null };

export type StoppedStep = Pick<Judged, "id" | "step" | "reason">;

/** What the judge has decided in a conversation: how often, and what the work still needs */
export type JudgedHere = { passed: number; stopped: number; open: StoppedStep[]; offer?: Offer };

/** Sites that the user could allow together as `target`, because the agents have opened that many pages there */
export type Offer = { target: string; sites: string[]; pages: number; answer?: "allowed" | "declined" };

/** What the user wants to be asked about each time */
export const askedKinds = ["tool", "changes"] as const;

/**
 * "tool" stands for one, as "server/tool", and "changes" for all tools of the MCP server `target`
 * that don't say they only read.
 */
export type AlwaysAsked = { kind: (typeof askedKinds)[number]; target: string };

/** The same as the settings list it */
export type ShownAsked = AlwaysAsked & { since: string };

/** Something that is not asked any more, for any expert or project */
export type Allowed = Target & {
  since: string;
  uses: number;
  /** When it was last used, or null */
  last: string | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** When a permission ends, unless it is used before. The user has then forgotten it. */
export function endOf({ since, last }: Allowed): Date {
  return new Date(Date.parse(last ?? since) + 90 * DAY_MS);
}

/** All sites below one. It takes two names after the star, because nobody means all of "*.com". */
const BELOW = /^\*\.(?=[^.]+\.[^.])/;

/** How a site is written in the list, and in `EXPERT.md` */
export const SITE = /^(\*\.[a-z0-9-]+\.)?[a-z0-9-]+(\.[a-z0-9-]+)*$/;

/** The repository that a permission is for. null for one that holds everywhere */
export const repositoryOf = ({ kind, target, repository }: Target) => (kind === "repository" ? target : (repository ?? null));

export function isSameTarget(one: Target, { kind, target, repository }: Target): boolean {
  return one.kind === kind && one.target === target && one.repository === repository;
}

/** Whether the user has allowed this, by itself or with others */
export function covers(allowed: Target, { kind, target, repository }: Target): boolean {
  if (allowed.kind !== kind || allowed.repository !== repository) return false;
  return (
    allowed.target === target ||
    (kind === "site" && BELOW.test(allowed.target) && target.endsWith(allowed.target.slice(1)))
  );
}

/** Reads a site as the user writes it, which can be the address of a page. null if it is none. */
export function toSite(text: string): string | null {
  const written = text.trim();
  const [below = ""] = BELOW.exec(written) ?? [];
  const rest = written.slice(below.length);
  const host = URL.parse(rest.includes("://") ? rest : `https://${rest}`)?.hostname ?? "";
  return SITE.test(below + host) ? below + host : null;
}

/** What a step is about in one line, and what else belongs to it */
export function describeStep(step: Step): { subject: string; content?: string } {
  switch (step.kind) {
    case "page":
      return { subject: step.url };
    case "browser":
      return step.does ? { subject: step.site, content: step.does.map(describeDeed).join("\n") } : { subject: step.url };
    case "tool":
      return { subject: `${step.server} / ${step.tool}`, content: step.input };
    case "command": {
      const [subject = "", ...rest] = step.command.split("\n");
      return { subject, ...(rest.length > 0 && { content: step.command }) };
    }
    case "network":
      return { subject: step.site, content: step.commands.join("\n") };
    case "folder":
      return { subject: step.path, ...(step.commands.length > 0 && { content: step.commands.join("\n") }) };
  }
}

const describeDeed = ({ on, text }: Deed) => (text === undefined ? `[${on}]` : `[${on}] ${text}`);

/** Whether the user wants to be asked about this each time */
export function mustAsk(asked: readonly AlwaysAsked[], question: Question): boolean {
  if (question.kind !== "tool") return false;
  const { server, readOnly } = question;
  return asked.some(({ kind, target }) =>
    kind === "tool" ? target === toolTarget(question) : target === server && !readOnly,
  );
}

export const toolTarget = ({ server, tool }: { server: string; tool: string }) => `${server}/${tool}`;

/**
 * What the user can allow for good so that a question doesn't come again. null for what is asked in
 * each conversation or each time.
 */
export function targetOf(question: Question): Target | null {
  if (question.kind === "page" && SITE.test(question.site)) return { kind: "site", target: question.site };
  if (question.kind === "browser" && !question.does) return { kind: "browser", target: question.site };
  if (question.kind === "tool" && question.readOnly) return { kind: "tools", target: question.server };
  if (question.kind === "change" && !isUnverified(question.verification)) return { kind: "repository", target: question.place };
  if (question.kind !== "command" && question.kind !== "network" && question.kind !== "folder") return null;
  const { place: repository } = question.repository ?? {};
  if (!repository) return null;
  if (question.kind === "network") return { kind: "connection", target: question.site, repository };
  if (question.kind === "folder") return { kind: "folder", target: question.path, repository };
  return question.inCopy ? { kind: "command", target: question.inCopy, repository } : null;
}
