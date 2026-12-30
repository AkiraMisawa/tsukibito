import type { Question } from "../shared/chat.ts";
import type { Target } from "../shared/permissions.ts";

/**
 * Questions with the same scope are not asked again after "allow in this conversation". Scopes are
 * saved, so whoever changes one has to change the saved ones, too.
 */
export function scopeOf(question: Question): string | null {
  switch (question.kind) {
    case "page":
      return `page:${question.site}`;
    case "browser":
      return question.does ? null : `browser:${question.site}`;
    case "tool":
      return `tool:${question.server}/${question.tool}`;
    case "write":
      return "write";
    case "network":
      return `network:${question.site}`;
    case "folder":
      return `folder:${question.path}`;
    case "signIn":
    case "expert":
    case "trigger":
    case "operation":
    case "comments":
    case "repository":
    case "command":
    case "standard":
    case "change":
      return null;
  }
}

/** The folder or site that a scope opens for the commands in the sandbox. null for any other */
export function openedBy(scope: string): Target | null {
  const [, prefix, target] = /^(folder|network):(.+)$/s.exec(scope) ?? [];
  if (target === undefined) return null;
  return { kind: prefix === "folder" ? "folder" : "connection", target };
}
