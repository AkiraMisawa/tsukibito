import { basename } from "node:path";
import { locales } from "../shared/locales/index.ts";
import type { SecretKind } from "../shared/secrets.ts";

/** A secret in a text, from `start` up to `end`. `name` is what the text calls it, if it does */
export type Found = { kind: SecretKind; name: string | null; value: string; start: number; end: number };

/** Keys and tokens that one can tell by their form, whatever stands around them */
const FORMS: [SecretKind, RegExp][] = [
  ["key", /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----|$)/g],
  // GitHub, GitLab, Slack, npm and PyPI
  ["token", /\b(?:gh[oprsu]_\w{30,}|github_pat_\w{30,}|glpat-[\w-]{20,}|xox[a-z]-[\w-]{10,}|npm_[a-zA-Z0-9]{30,}|pypi-[\w-]{30,})/g],
  // Anthropic, OpenAI, Stripe, Google, AWS and Artifactory
  ["token", /\b(?:sk-[\w-]{20,}|[rs]k_live_\w{16,}|AIza[\w-]{35}|A[KS]IA[A-Z0-9]{16}\b|AKCp\w{50,}|cmVmd\w{50,})/g],
  ["token", /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/g],
  ["token", /\b(?:Bearer|Basic) +(?<value>[\w.~+/=-]{16,})/gi],
  // https://me:abc@example.com
  ["password", /:\/\/[^\s/:@"'`]*:(?<value>[^\s/@"'`]+)@/g],
];

/** How names of secrets end, such as DB_PASSWORD, apiKey or the names of Rails and Django */
const NAME =
  "(?:passw(?:or)?d|passphrase|pwd|(?<![a-z])pass|secret|token|credentials?|(?:api|access|account|private|secret|signing|encryption|shared|subscription|master|auth)[_.-]?key)(?:_base|[_-]?\\d{1,2})?";
/** With a value in quotes: password: "abc", "apiKey": "abc", or token => 'abc' */
const QUOTED = new RegExp(
  `${NAME}\\\\{0,3}["'\`]?\\]?\\s*(?:[:=]=?|=>|:=)\\s*\\\\{0,3}(?<quote>["'\`])(?<value>[^"'\`\\s\\\\]{6,300})\\\\{0,3}\\k<quote>`,
  "gi",
);
/** As in the settings of .NET: key="password" value="abc" */
const ATTRIBUTE = new RegExp(`${NAME}["']\\s+value\\s*=\\s*["'](?<value>[^"'\\s]{6,300})["']`, "gi");
/** PASSWORD=abc, password: abc, or --password abc */
const PLAIN = new RegExp(
  `${NAME}(?<between>[ \\t]*[:=][ \\t]*| +)(?<value>[^\\s"'\`,;&<>(){}[\\]\\\\]{6,300})(?<next>.?)`,
  "gi",
);
/** What people write: "the password is abc1". Between them can be a word of another language. */
const SENTENCE = new RegExp(
  `(?:${Object.values(locales).map(({ secrets }) => secrets.words).join("|")})(?: is)?[^\\w\\n()[\\]{}<>.,;/\\\\@!?#$%^&*|+-]{1,4}(?<value>(?=\\S*\\d)[a-z0-9][\\w!@#$%^&*~+?.-]{5,60})`,
  "gi",
);

const PASSWORD_NAME = /(?:passw(?:or)?d|passphrase|pwd|pass)(?:[_-]?\d{1,2})?$/i;
/** Names that end the same but hold nothing secret. Most of them are for going on in a list. */
const HARMLESS_NAME =
  /(?:next|page|cursor|continuation|cancell?ation|sync|resume|public[_.-]?key|csrf|xsrf)[_.-]?token$/i;

/** Values that stand for something else: ${NAME}, <password>, %NAME%, "your-token" */
const PLACEHOLDER =
  /^[$%<{*.#[]|\$\{|\{\{|example|placeholder|change[_-]?me|your[_-]|dummy|redacted|x{4}|\*{3}|\.{3}$|^(?:pass(?:word|wd)?|pwd|secret|token)$/i;
/** What stands there in code: process.env.TOKEN, !this.#token, Uint8Array, ./token.txt or an address */
const REFERENCE =
  /^!{0,2}(?:[a-z_$][\w$]*(?:\?\.|[.:])+#?)+[a-z_$][\w$]*!?$|^(?:u?int\d+|float\d+|base64)(?:array|url)?$|^\.{0,2}\/|^[a-z]:[\\/]|^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * Finds passwords, keys and tokens in a text by their form or by the names in front of them. It can't
 * find all of them. `known` are values that are secret for sure, with their names.
 */
export function findSecrets(text: string, known: ReadonlyMap<string, string> = new Map()): Found[] {
  const found: Found[] = [];
  const add = (kind: SecretKind, name: string | null, value: string, start: number) =>
    found.push({ kind, name, value, start, end: start + value.length });

  for (const [value, name] of known) {
    for (let at = text.indexOf(value); at !== -1; at = text.indexOf(value, at + value.length)) {
      add("variable", name, value, at);
    }
  }
  for (const [kind, form] of FORMS) {
    for (const match of text.matchAll(form)) {
      const value = match.groups?.value ?? match[0];
      if (!PLACEHOLDER.test(value)) add(kind, null, value, placeOf(value, match));
    }
  }
  for (const match of [...text.matchAll(QUOTED), ...text.matchAll(ATTRIBUTE)]) {
    const { value = "" } = match.groups!;
    const name = nameAt(text, match.index);
    if (isRandom(value) && !HARMLESS_NAME.test(name)) add(kindOf(name), name, value, placeOf(value, match));
  }
  for (const match of text.matchAll(PLAIN)) {
    const { between = "", value = "", next = "" } = match.groups!;
    const name = nameAt(text, match.index);
    if (HARMLESS_NAME.test(name) || (!/[:=]/.test(between) && !name.startsWith("--"))) continue;
    // A call or a list is code.
    if (next === "(" || next === "[") continue;
    // As in the settings of a program: DB_PASSWORD=abc
    const isSetting = /^[A-Z][A-Z0-9_]*$/.test(name) && between === "=" && !isStandIn(value);
    if (isSetting || isRandom(value)) add(kindOf(name), name, value, match.index + match[0].length - next.length - value.length);
  }
  for (const match of text.matchAll(SENTENCE)) {
    const value = match.groups!.value!.replace(/[.!?]+$/, "");
    if (value.length >= 6 && isRandom(value)) add("password", null, value, match.index + match[0].lastIndexOf(value));
  }
  return withoutOverlaps(found);
}

/** Puts the mark in place of the secrets, which are in the order of the text. */
export function replaceSecrets(text: string, found: Found[], mark: string): string {
  let [replaced, end] = ["", 0];
  for (const one of found) {
    replaced += text.slice(end, one.start) + mark;
    end = one.end;
  }
  return replaced + text.slice(end);
}

/** Whether a file usually holds nothing but secrets */
export function isSecretFile(path: string): boolean {
  const name = basename(path.replaceAll("\\", "/")).toLowerCase();
  if (/^\.env(\.|$)/.test(name)) return !/\.(example|sample|template|dist|defaults?)$/.test(name);
  return (
    /^id_(rsa|dsa|ecdsa|ed25519)(_sk)?$/.test(name) ||
    /\.(key|p12|pfx|jks|keystore|kdbx|ppk)$/.test(name) ||
    /^(\.netrc|_netrc|\.pgpass|\.git-credentials|\.htpasswd|credentials(\.json)?|secrets?\.(json|ya?ml|toml))$/.test(name)
  );
}

/** The whole name whose end is at `end`, with the dashes of an option */
function nameAt(text: string, end: number): string {
  let start = end;
  while (start > 0 && end - start < 60 && /[\w.-]/.test(text[start - 1]!)) start--;
  return text.slice(start).match(/^[\w.-]+/)?.[0] ?? "";
}

const kindOf = (name: string): SecretKind => (PASSWORD_NAME.test(name) ? "password" : "token");

/** The value is the last part of what was found. */
const placeOf = (value: string, match: RegExpExecArray) => match.index + match[0].lastIndexOf(value);

export const isStandIn = (value: string) => PLACEHOLDER.test(value) || REFERENCE.test(value);

/** Whether a value looks made up by a person or a machine, and not like a word or a name in code */
export function isRandom(value: string): boolean {
  if (isStandIn(value) || !/[a-z]/i.test(value)) return false;
  return /\d/.test(value) || /[!@#$%^&*~+]/.test(value.slice(0, -1));
}

/** Two rules can find the same one. The longer one counts. */
function withoutOverlaps(found: Found[]): Found[] {
  const sorted = found.toSorted((a, b) => a.start - b.start || b.end - a.end);
  const kept: Found[] = [];
  for (const one of sorted) if (one.start >= (kept.at(-1)?.end ?? 0)) kept.push(one);
  return kept;
}
