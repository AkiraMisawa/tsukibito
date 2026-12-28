export type Correction = { heard: string; write: string };

/** Text of the same kind makes up a word. Japanese has no spaces to tell. */
const WORDS = /[\p{Script=Latin}\p{Mark}\d&-]+|[\p{Script=Katakana}\u30fc]+|\p{Script=Han}+|\p{Script=Hiragana}+|\s+|./gsu;
/** Hiragana mostly joins the words of a sentence, so it isn't what a term is made of. */
const LETTER = String.raw`[\p{Script=Latin}\p{Script=Katakana}\p{Script=Han}\p{Mark}\d&\u30fc\-]`;
const TERM = new RegExp(`^${LETTER}{2,}$`, "u");
/** Names such as "Expected Shortfall" can have several words. */
const FIRST_TERM = new RegExp(String.raw`^(\p{Lu}${LETTER}*(?: \p{Lu}${LETTER}*)+|${LETTER}{2,})`, "u");
const LONGEST = 24;

/**
 * The words that the user has replaced by others. What was added or left out in between isn't among
 * them. Only `spoken` counts, which is a part of `before`: the rest didn't come from the voice.
 */
export function findCorrections(before: string, after: string, spoken: string): Correction[] {
  const from = before.indexOf(spoken);
  const found: Correction[] = [];
  for (const { start, old, text } of compare(split(before), split(after))) {
    const heard = old.trim();
    if (start < from || start + heard.length > from + spoken.length || !TERM.test(heard)) continue;
    const write = FIRST_TERM.exec(text.trim())?.[0];
    if (write && write.length <= LONGEST && write !== heard) found.push({ heard, write });
  }
  return found;
}

const split = (text: string) => text.match(WORDS) ?? [];

type Change = {
  /** Where it is in the old text */
  start: number;
  old: string;
  text: string;
};

/** Finds what is different between two texts, given as their words. */
function compare(before: string[], after: string[]): Change[] {
  // How many words are the same at most from there on, for each pair of places
  const same = Array.from({ length: before.length + 1 }, () => new Uint16Array(after.length + 1));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      same[i]![j] =
        before[i] === after[j] ? same[i + 1]![j + 1]! + 1 : Math.max(same[i + 1]![j]!, same[i]![j + 1]!);
    }
  }

  const changes: Change[] = [];
  let [i, j, at] = [0, 0, 0];
  /** The space since the last change. Changes with nothing else between them are one. */
  let space: string | null = null;
  while (i < before.length || j < after.length) {
    if (i < before.length && before[i] === after[j]) {
      const word = before[i]!;
      space = space !== null && !word.trim() ? space + word : null;
      [i, j, at] = [i + 1, j + 1, at + word.length];
      continue;
    }
    const last = space === null ? undefined : changes.at(-1);
    const change = last ?? { start: at, old: "", text: "" };
    if (last) [last.old, last.text] = [last.old + space, last.text + space];
    else changes.push(change);
    space = "";
    if (j >= after.length || (i < before.length && same[i + 1]![j]! >= same[i]![j + 1]!)) {
      change.old += before[i]!;
      at += before[i++]!.length;
    } else change.text += after[j++]!;
  }
  return changes;
}
