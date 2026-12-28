/** What models usually read as one token: a short word or a part of a long one, digits, signs, a new line */
const PIECES = /[A-Za-z]{1,8}|\d{1,3}|[!-/:-@[-`{-~]+|\n|[^\x00-\x7f]/g;
/** Tokens per character of Japanese and other scripts */
const PER_CHARACTER = 0.8;

/**
 * About how many tokens a model reads in a text. Each model counts in its own way. Compared with
 * o200k, which OpenAI uses, this was at most 20% off for prose, lists of files and Japanese.
 */
export function estimateTokens(text: string): number {
  const count = (text.match(PIECES) ?? []).reduce(
    (sum, piece) => sum + (piece.charCodeAt(0) < 128 ? 1 : PER_CHARACTER),
    0,
  );
  return Math.round(count);
}
