import type { Question } from "./chat.ts";

/** What the user can allow for good: a site, or the tools of an MCP server that only read */
export const allowedKinds = ["site", "tools"] as const;
export type AllowedKind = (typeof allowedKinds)[number];

/** `target` is a site, all sites below one such as "*.example.com", or the name of a server */
export type Target = { kind: AllowedKind; target: string };

/** Something that a model can judge in place of the user */
export type Step = Extract<Question, { kind: "page" | "tool" }>;

/** A step that went ahead because the judge found that the user wants it */
export type Passed = { id: string; at: string; chatId: string; step: Step; reason: string };

/** The same as the settings show it. `title` is the one of the conversation, or null if it is gone */
export type ShownPassed = Passed & { title: string | null };

/** Something that is not asked any more, for any expert or project */
export type Allowed = Target & {
  since: string;
  uses: number;
  /** When it was last used, or null */
  last: string | null;
};

/** All sites below one. It takes two names after the star, because nobody means all of "*.com". */
const BELOW = /^\*\.(?=[^.]+\.[^.])/;

/** How a site is written in the list, and in `EXPERT.md` */
export const SITE = /^(\*\.[a-z0-9-]+\.)?[a-z0-9-]+(\.[a-z0-9-]+)*$/;

/** Whether the user has allowed this, by itself or with others */
export function covers(allowed: Target, { kind, target }: Target): boolean {
  if (allowed.kind !== kind) return false;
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

/**
 * What the user can allow for good so that a question doesn't come again. null for what has
 * consequences, which is asked in each conversation or each time.
 */
export function targetOf(question: Question): Target | null {
  if (question.kind === "page" && SITE.test(question.site)) return { kind: "site", target: question.site };
  if (question.kind === "tool" && question.readOnly) return { kind: "tools", target: question.server };
  return null;
}
