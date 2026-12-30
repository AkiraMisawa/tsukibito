/** Nothing but these needs a closer look. Most code has none. */
const UNUSUAL = /[^\t\n\r -~]/;

const VARIANTS = "[\\u180B-\\u180D\\u180F\\uFE00-\\uFE0F\\u{E0100}-\\u{E01EF}]";
const TAGS = "[\\u{E0020}-\\u{E007F}]";
/** A character that a joiner or a variant can belong to */
const OTHER = "[^\\p{ASCII}\\p{Default_Ignorable_Code_Point}]";

/**
 * Characters that nobody sees, although a computer reads them, such as one that reverses the order
 * of what follows. The first group has those that belong to an emoji or to a script that needs them.
 */
const UNSEEN = new RegExp(
  [
    `((?<=${OTHER}\\uFE0F?)[\\u200C\\u200D]|(?<=${OTHER})${VARIANTS}|\\uFE0F(?=\\u20E3)|(?<=\\u{1F3F4}${TAGS}*)${TAGS})`,
    "(?![\\t\\n\\r])[\\p{Default_Ignorable_Code_Point}\\p{Cc}\\u2028\\u2029]",
  ].join("|"),
  "gu",
);

const nameOf = (character: string) => `U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;

/** Writes characters that nobody sees with their number. */
export const showUnseen = (text: string): string =>
  UNUSUAL.test(text) ? text.replace(UNSEEN, (character, belongs) => belongs ?? `⟨${nameOf(character)}⟩`) : text;

/** The names of those that a text has more often than before */
export function newUnseen(before: string, after: string): string[] {
  const [known, now] = [before, after].map(countUnseen) as [Map<string, number>, Map<string, number>];
  return [...now].flatMap(([name, count]) => (count > (known.get(name) ?? 0) ? name : [])).sort();
}

function countUnseen(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  if (!UNUSUAL.test(text)) return counts;
  for (const [character, belongs] of text.matchAll(UNSEEN)) {
    if (belongs === undefined) counts.set(nameOf(character), (counts.get(nameOf(character)) ?? 0) + 1);
  }
  return counts;
}
