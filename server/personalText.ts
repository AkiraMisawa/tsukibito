import { homedir, userInfo } from "node:os";

/** Home folders on every system, and addresses for mail but not those of Git such as git@github.com */
const PATTERNS = [
  /(?:\b[a-z]:)?[\\/](?:users|home)[\\/][^\\/\s"'`<>|)]+/gi,
  /\b(?!git@)[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi,
];
/** Shorter names are also parts of usual text. */
const SHORTEST_NAME = 4;

/** Finds what looks personal in a text that others will read. */
export function findPersonal(text: string): string[] {
  const { username } = userInfo();
  const own = [homedir(), ...(username.length >= SHORTEST_NAME ? [username] : [])]
    .filter((word) => new RegExp(`(?<![\\w-])${escape(word)}(?![\\w-])`, "i").test(text));
  const found = PATTERNS.flatMap((pattern) => text.match(pattern) ?? []);
  // A path already shows the name in it.
  return [...new Set([...found, ...own])].filter(
    (one, _, all) => !all.some((other) => other !== one && other.includes(one)),
  );
}

/** Only what a difference adds */
export function addedText(difference: string): string {
  return difference.split("\n").filter((line) => line.startsWith("+")).join("\n");
}

function escape(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
}
