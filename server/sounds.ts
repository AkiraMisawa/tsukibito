// Finds the terms that a text has in katakana. Japanese has fewer sounds than English, so both are brought
// to the few that are left: "Volga" and what a Japanese speaker makes of it become "borga".

/** The katakana from U+30A1 on. One with a plus changes the vowel of the letter before. */
const KANA =
  "+a a +i i +u u +e e +o o ka ga ki gi ku gu ke ge ko go sa sa si si su su se se so so ta da ti si - tu su te de to do na ni nu ne no ha ba pa hi bi pi fu bu pu he be pe ho bo po ma mi mu me mo +a a +u u +o o ra ri ru re ro +a wa i e o n bu ka ke".split(
    " ",
  );
const FIRST_KANA = 0x30a1;
/** Words with a dot between them, or a line that makes a sound longer, are one word. */
const IN_KATAKANA = /[\u30a1-\u30f6][\u30a1-\u30f6\u30fb\u30fc]+/g;
const ALL_KATAKANA = new RegExp(`^${IN_KATAKANA.source}$`);

/** With fewer consonants than this, the vowels have to be the same, too. */
const ENOUGH_CONSONANTS = 5;
/** Another word that is written together with a term has as many letters as this. */
const SHORTEST_NEIGHBOUR = 3;

/** How English is said in Japanese */
const SPELLINGS: [RegExp, string][] = [
  [/([^aeiou])\1/g, "$1"],
  [/a([^aeiou])e$/, "e$1"],
  [/i([^aeiou])e$/, "ai$1"],
  [/([^aeiou])e$/, "$1"],
  [/[aeiou]r(?![aeioul])/g, "a"],
  [/[ts]ion/g, "son"],
  [/sch|sh|th/g, "s"],
  [/tch|ch/g, "ti"],
  [/ph/g, "f"],
  [/wh/g, "how"],
  [/qua/g, "kuo"],
  [/ck|q/g, "k"],
  [/x/g, "ks"],
  [/c(?=[eiy])|[zj]/g, "s"],
  [/c/g, "k"],
  [/v/g, "b"],
  [/l/g, "r"],
  [/y/g, "i"],
];

/**
 * What the text has in katakana, and how the glossary writes it. `mistakes` are what was taught as
 * [heard, right]: another time, the same word may come out a little different.
 */
export function findBySound(text: string, terms: string[], mistakes: (readonly [string, string])[] = []): Map<string, string> {
  const sounds = new Map<string, string>();
  for (const [heard, term] of mistakes) if (ALL_KATAKANA.test(heard)) sounds.set(soundOfKatakana(heard), term);
  for (const term of terms) {
    const sound = soundOfTerm(term);
    if (sound && !sounds.has(sound)) sounds.set(sound, term);
  }
  const found = new Map<string, string>();
  for (const [word] of text.matchAll(IN_KATAKANA)) {
    const written = terms.includes(word) ? null : findIn(word, sounds);
    if (written) found.set(word, written);
  }
  return found;
}

/** Takes the word as a whole, or else its longest beginning or end that is a term. */
function findIn(word: string, sounds: Map<string, string>): string | null {
  const whole = termFor(word, sounds, 1);
  if (whole) return whole;
  for (let length = word.length - SHORTEST_NEIGHBOUR; length >= SHORTEST_NEIGHBOUR; length--) {
    for (const at of [length, word.length - length]) {
      const parts = [word.slice(0, at), word.slice(at)];
      if (!startsLetter(parts[1]!)) continue;
      const terms = parts.map((part) => termFor(part, sounds, ENOUGH_CONSONANTS));
      if (terms.every(Boolean)) return terms.join(" ");
      if (terms.some(Boolean)) return parts.map((part, index) => terms[index] ?? part).join("");
    }
  }
  return null;
}

function termFor(word: string, sounds: Map<string, string>, least: number): string | null {
  const said = soundOfKatakana(word);
  const consonants = consonantsOf(said);
  if (consonants.length < least) return null;
  const same = sounds.get(said);
  if (same) return same;
  if (consonants.length < ENOUGH_CONSONANTS) return null;
  return [...sounds].find(([sound]) => consonantsOf(sound) === consonants)?.[1] ?? null;
}

/** Null if the term is read letter by letter, or has other letters than English ones */
function soundOfTerm(term: string): string | null {
  if (!/^[a-z][a-z' -]*[a-z]$/i.test(term) || term === term.toUpperCase()) return null;
  const words = term.toLowerCase().split(/[^a-z]+/);
  const say = (word: string) => SPELLINGS.reduce((said, [from, to]) => said.replace(from, to), word);
  const sound = shorten(words.map(say).join(""));
  return sound.length < 3 ? null : sound;
}

function soundOfKatakana(word: string): string {
  let said = "";
  for (const letter of word) {
    const sound = KANA[letter.charCodeAt(0) - FIRST_KANA] ?? "-";
    if (sound.startsWith("+")) said = said.replace(/[aeiou]$/, "") + sound.slice(1);
    else if (sound !== "-") said += sound;
  }
  return shorten(said.replace(/n(?=[mn])/g, ""));
}

/** Leaves out the vowels that Japanese puts between consonants, and takes the two long forms of "e" for one. */
const shorten = (sound: string) =>
  sound
    .replace(/n(?=[bp])/g, "m")
    .replace(/u/g, "")
    .replace(/ei/g, "e")
    .replace(/(?<=[td])o(?![aeio])/g, "");

const consonantsOf = (sound: string) => sound.replace(/[aeio]/g, "");

/** Whether it is no small letter or line, which belong to the letter before */
const startsLetter = (word: string) => /^[^\u30fb\u30fc]/.test(word) && !KANA[word.charCodeAt(0) - FIRST_KANA]?.match(/^[+-]/);
