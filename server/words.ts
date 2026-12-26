/** Makes full-width and half-width characters, and upper and lower case, compare as equal. */
export function normalize(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}

/** The words of a search, ready to compare with normalized text */
export function wordsOf(query: string): string[] {
  return normalize(query).split(/\s+/).filter(Boolean);
}
