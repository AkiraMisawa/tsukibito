import { standingOf, type Condition, type Verification } from "../shared/conditions.ts";
import { inOneLine } from "./conditions.ts";

/** Around what the app writes into the description of a pull request, where people don't see them */
const BEGIN = "<!-- tsukibito: conditions -->";
const END = "<!-- /tsukibito -->";

/** A condition in the language of a description */
type Translated = { condition: string; line: string };

/**
 * What the description of a pull request says about the conditions, in Markdown, or null if there are
 * none. The app sets the ticks, by what it has seen. It adds no words of its own, because it doesn't
 * know the language of the description. `translated` has all of them if that isn't the language of the
 * conditions.
 */
export function listConditions({ conditions, dropped }: Verification, translated?: Translated[]): string | null {
  const lines = new Map(translated?.map(({ condition, line }) => [inOneLine(condition), inOneLine(line)]));
  const missing = [...conditions.map(({ what }) => what), ...dropped].filter((what) => translated && !lines.get(what));
  if (missing.length > 0) throw new Error(`in_its_language has no line for: ${missing.join("; ")}`);
  const list = [
    ...conditions.map((condition) => `- [${standingOf(condition) === "verified" ? "x" : " "}] ${lines.get(condition.what) ?? describe(condition)}`),
    ...dropped.map((what) => `- ~~${lines.get(what) ?? what}~~`),
  ];
  return list.length > 0 ? list.join("\n") : null;
}

/** Puts the list into a description, in place of the one from an earlier change. What people have written stays. */
export function withConditions(description: string, list: string): string {
  const from = description.lastIndexOf(BEGIN);
  const to = description.indexOf(END, from);
  const marked = `${BEGIN}\n${list}\n${END}`;
  if (from < 0 || to < 0) return `${description.trimEnd()}\n\n${marked}`.trimStart();
  return description.slice(0, from) + marked + description.slice(to + END.length);
}

function describe(condition: Condition): string {
  const standing = standingOf(condition);
  const said = standing === "verified" || standing === "failed" ? condition.evidence!.at(-1)!.said : "";
  return inOneLine(said ? `${condition.what}: ${said}` : condition.what);
}
