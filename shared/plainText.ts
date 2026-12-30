/** The lines of a Markdown text without its marks, its tables and its code */
export function plainLines(markdown: string): string[] {
  return markdown
    .split(/^\s*```.*$/m)
    // Every other part is code.
    .filter((_, index) => index % 2 === 0)
    .flatMap((part) => part.split("\n"))
    .filter((line) => !line.trimStart().startsWith("|"))
    .map(toPlain)
    .filter(Boolean);
}

/** For what stands in a list, because a title can come from any message */
export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export function shortened(text: string, length: number): string {
  return text.length > length ? `${text.slice(0, length).toWellFormed()}…` : text;
}

/** Takes away what Markdown adds to a line. */
function toPlain(line: string): string {
  return line
    .replace(/^\s*(?:#+|>|[-*+]|\d+[.)])\s+/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .trim();
}
