import { readingWords } from "../shared/locales/reading.ts";
import { normalize } from "../shared/words.ts";

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
/** Japanese writes with Hiragana what holds a sentence together. Numbers are mostly dates. */
const SAYS_LITTLE = /^[\p{Script=Hiragana}\d]*$/u;
/** The same for a search, in which longer ones can be names, such as those of fruits */
const PARTICLE = /^\p{Script=Hiragana}{1,2}$/u;
const PLURAL = /(?<=^[a-z]{3,})s$/;
const COMMON = new Set(
  Object.values(readingWords).flatMap(({ common }) => common.split(" ").map(simplify)),
);

/** The words that tell what a text is about */
export function tellingWords(text: string): Set<string> {
  // "P&L" is one word.
  const joined = normalize(text).replace(/(?<=\w)&(?=\w)/g, "");
  const words = split(joined)
    .map(simplify)
    .filter((word) => word.length > 1 && !SAYS_LITTLE.test(word) && !COMMON.has(word));
  return new Set(words);
}

/** The words in a normalized text, also in languages that write no spaces between them */
export const split = (text: string): string[] =>
  [...segmenter.segment(text)].filter(({ isWordLike }) => isWordLike).map(({ segment }) => segment);

/** Whether a word of a search doesn't tell what it is about */
export const saysLittle = (word: string): boolean => PARTICLE.test(word) || COMMON.has(simplify(word));

/** Makes "trades" and "trade" the same word. */
export function simplify(word: string): string {
  return word.replace(PLURAL, "");
}
