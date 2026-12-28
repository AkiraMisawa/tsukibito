import type { TermSource } from "../shared/glossary.ts";

// Finds technical terms in texts without a model. Most of them are in Latin letters, whatever the
// language around them.

/** Code, addresses and paths have names that nobody says. */
const NOT_SAID = /^ *(`{3,}|~{3,}).*?^ *\1|`[^`\n]*`|\b[a-z][a-z+.-]*:\/\/\S+|\S*[/\\_@=]\S*|\b\w+\.\w+\S*/gms;
/** FRTB, Vega, P&L or Black-Scholes */
const WORD = /(?<![\p{Script=Latin}\d-])[A-Za-z][A-Za-z\d]*(?:[&-][A-Za-z\d]+)*(?![\p{Script=Latin}\d-])/gu;
const OTHER_SCRIPT = /(?!\p{Script=Latin})\p{Letter}/u;
/** What stands before the first word of a sentence */
const OPENING = /(?:^[\s\d#>*+.()[\]|"'-]*|[.!?:|][\s"'(*]+)$/;
const HEADING = /^\s*#/;
const ACRONYM = /[A-Z].*[A-Z]/;
const CAPITAL = /^[A-Z]/;
/** Shorter ones in small letters are words such as "for". */
const LEAST_LETTERS = 4;
const MOST_LETTERS = 60;

/** The terms in a text, as often as they are there */
export function termsIn(text: string): string[] {
  return text.replace(NOT_SAID, " / ").split("\n").flatMap(termsInLine);
}

function termsInLine(line: string): string[] {
  // Between words of another script, each Latin one is special. In a heading, most have a capital.
  const isForeign = OTHER_SCRIPT.test(line);
  const isHeading = HEADING.test(line);
  const terms: string[] = [];
  let last = { end: -1, isName: false };
  for (const { 0: word, index } of line.matchAll(WORD)) {
    const before = line.slice(0, index);
    const isAcronym = ACRONYM.test(word);
    const isName = CAPITAL.test(word) && (isForeign || (!isHeading && !OPENING.test(before)));
    // Expected Shortfall
    if (isName && last.isName && before.endsWith(" ") && last.end === index - 1) {
      terms.push(`${terms.pop()} ${word}`);
    } else if ((isAcronym || isName) && word.length > 1) {
      terms.push(word);
    } else if (isForeign && word.length >= LEAST_LETTERS) {
      terms.push(word);
    }
    last = { end: index + word.length, isName: isName && word.length > 1 };
  }
  return terms.filter(({ length }) => length <= MOST_LETTERS);
}

export type FoundTerm = { write: string; count: number; sources: TermSource[] };

/** The terms of all texts, the most frequent ones first. How most write one counts. */
export function countTerms(texts: { source: TermSource; text: string }[]): FoundTerm[] {
  const found = new Map<string, { spellings: Map<string, number>; count: number; sources: Set<TermSource> }>();
  for (const { source, text } of texts) {
    for (const term of termsIn(text)) {
      const key = term.toLowerCase();
      const entry = found.get(key) ?? { spellings: new Map(), count: 0, sources: new Set() };
      entry.spellings.set(term, (entry.spellings.get(term) ?? 0) + 1);
      entry.count++;
      entry.sources.add(source);
      found.set(key, entry);
    }
  }
  return [...found.values()]
    .map(({ spellings, count, sources }) => ({
      write: [...spellings].reduce((most, next) => (next[1] > most[1] ? next : most))[0],
      count,
      sources: [...sources],
    }))
    .sort((a, b) => b.count - a.count || a.write.localeCompare(b.write));
}
