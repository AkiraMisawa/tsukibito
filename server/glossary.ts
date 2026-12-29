import { globSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { Term, TermDraft, TermSource } from "../shared/glossary.ts";
import type { Fix } from "../shared/speech.ts";
import { UserError } from "./errors.ts";
import type { Experts } from "./experts.ts";
import { readIfExists, writeText } from "./files.ts";
import { isInside } from "./permissions.ts";
import type { Projects } from "./projects.ts";
import { findBySound } from "./sounds.ts";
import { countTerms, type FoundTerm } from "./terms.ts";

/** In the folder of the app, and in the repository of the user */
export const GLOSSARY = "glossary.json";
/** More hints make the recognition worse. */
const MOST_HINTS = 100;

/** Azure OpenAI takes no other hints. */
const word = z.string().trim().min(1).max(60).regex(/^[^<>\r\n]*$/);

const entrySchema = z.strictObject({
  write: word,
  heard: z.array(word).default([]),
  /** Whether it comes from a correction */
  learned: z.boolean().default(false),
});
const fileSchema = z.strictObject({
  $schema: z.string().optional(),
  terms: z.array(entrySchema).default([]),
  /** Terms from the files of experts and projects that the user has removed */
  ignored: z.array(word).default([]),
});

export const termSchema: z.ZodType<TermDraft> = z
  .strictObject({ write: word, heard: z.array(word), origin: z.enum(["own", "learned", "found"]) })
  .refine(({ write, heard }) => !heard.includes(write));

type Entry = z.infer<typeof entrySchema>;
type Entries = Pick<z.infer<typeof fileSchema>, "terms" | "ignored">;

/** A text of an expert or a project */
export type TermText = { source: TermSource; text: string };

/** The terms that voice input should know. The file has only what the user has decided. */
export class Glossary {
  readonly #path: string;

  constructor(home: string) {
    this.#path = join(home, GLOSSARY);
  }

  /** The user's own terms, the newest first, and then those in the texts, the most frequent first */
  list(texts: TermText[]): Term[] {
    const { terms, ignored } = this.#read();
    const found = countTerms(texts);
    const own = terms.toReversed().map(({ write, heard, learned }): Term => {
      const sources = found.find((term) => isSame(term.write, write))?.sources ?? [];
      return { write, heard, origin: learned ? "learned" : "own", sources };
    });
    const known = [...terms.map(({ write }) => write), ...ignored];
    const isNew = ({ write }: FoundTerm) => !known.some((one) => isSame(one, write));
    const others = found.filter(isNew).map(({ write, sources }): Term => ({ write, heard: [], origin: "found", sources }));
    return [...own, ...others];
  }

  add({ write, heard, origin }: TermDraft): void {
    const { terms, ignored } = this.#read();
    const known = terms.find((term) => isSame(term.write, write));
    if (origin !== "found" && known?.write === write && heard.every((one) => known.heard.includes(one))) {
      throw new UserError("term-exists", write);
    }
    // One mistake can't stand for two terms.
    const others = terms
      .filter((term) => term !== known)
      .map((term) => ({ ...term, heard: term.heard.filter((one) => !heard.some((other) => isSame(one, other))) }));
    const entry = { write, heard: unique([...(known?.heard ?? []), ...heard]), learned: known?.learned ?? origin === "learned" };
    this.#write({
      terms: origin === "found" ? terms : [...others, entry],
      ignored: ignored.filter((one) => !isSame(one, write)),
    });
  }

  /** Takes out a term. It also stays away if it is in the texts. */
  remove(write: string, texts: TermText[]): void {
    const { terms, ignored } = this.#read();
    const isFound = countTerms(texts).some((term) => isSame(term.write, write));
    this.#write({
      terms: terms.filter((term) => !isSame(term.write, write)),
      ignored: isFound ? unique([...ignored, write]) : ignored,
    });
  }

  #read(): Entries {
    return readGlossary(readIfExists(this.#path));
  }

  #write(entries: Entries): void {
    writeText(this.#path, formatGlossary(entries));
  }
}

/** Reads the texts in which experts and projects keep what they know. */
export async function readTermTexts(experts: Experts, projects: Projects): Promise<TermText[]> {
  const ofExperts = experts.list().filter(({ problem }) => !problem).map(async ({ id, name }) => {
    const { directory, description, instructions } = experts.get(id);
    const paths = globSync(["knowledge/**/*.md", "skills/*/SKILL.md"], { cwd: directory })
      .map((path) => join(directory, path))
      .filter((path) => isInside(path, directory));
    const texts = await Promise.all(paths.map((path) => readFile(path, "utf8")));
    return { source: { kind: "expert" as const, id, name }, text: [description, instructions, ...texts].join("\n") };
  });
  const ofProjects = projects.list().filter(({ problem }) => !problem).map(({ id, name, goal, instructions }) => {
    const notes = projects.files(id).filter(({ kind }) => kind === "memory");
    const texts = notes.map(({ file }) => projects.read(id, file) ?? "");
    return { source: { kind: "project" as const, id, name }, text: [goal, instructions, ...texts].join("\n") };
  });
  return [...(await Promise.all(ofExperts)), ...ofProjects];
}

/**
 * The terms that go along with a recording, the most important first: the user's own, those of whoever
 * the user talks to, and then the others.
 */
export function pickHints(terms: Term[], about: { expert?: string; project?: string }): string[] {
  const isNear = ({ sources }: Term) => sources.some(({ kind, id }) => about[kind] === id);
  const own = terms.filter(({ origin }) => origin !== "found");
  const found = terms.filter(({ origin }) => origin === "found");
  const hints = [...own, ...found.filter(isNear), ...found.filter((term) => !isNear(term))];
  return hints.slice(0, MOST_HINTS).map(({ write }) => write);
}

/**
 * Puts right what the glossary knows to be misheard, also at the beginning of a sentence, and writes terms
 * that are there in katakana its way.
 */
export function putRight(heard: string, terms: Term[]): { text: string; fixed: Fix[] } {
  const taught = terms.flatMap(({ write, heard }) => heard.map((one) => [one.toLowerCase(), write] as const));
  const known = new Map([...findBySound(heard, terms.map(({ write }) => write), taught), ...taught]);
  if (known.size === 0) return { text: heard, fixed: [] };
  const fixed = new Map<string, Fix>();
  const text = heard.replace(anyOf([...known.keys()], "giu"), (from) => {
    const to = known.get(from.toLowerCase()) ?? from;
    if (to !== from) fixed.set(from, { from, to });
    return to;
  });
  return { text, fixed: [...fixed.values()] };
}

/** Which of the words are in a text, in the order of the text */
export function wordsIn(text: string, words: string[]): string[] {
  return words.length === 0 ? [] : unique(text.match(anyOf(words)) ?? []);
}

/** Finds whole words. Japanese has no spaces, so only letters of the same kind make a word longer. */
function anyOf(words: string[], flags = "gu"): RegExp {
  const patterns = words
    .toSorted((a, b) => b.length - a.length)
    .map((word) => {
      const [first, last] = [word.at(0)!, word.at(-1)!].map((letter) => KINDS.find((kind) => kind.test(letter)));
      const text = word.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
      return `${first ? `(?<!${first.source})` : ""}${text}${last ? `(?!${last.source})` : ""}`;
    });
  return new RegExp(patterns.join("|"), flags);
}

/** The second one is what makes a sound longer in katakana. It belongs to no script. */
const KINDS = [/[\p{Script=Latin}\d]/u, /[\p{Script=Katakana}\u30fc]/u];

function readGlossary(text: string | null): Entries {
  if (!text?.trim()) return { terms: [], ignored: [] };
  try {
    return fileSchema.parse(JSON.parse(text));
  } catch (error) {
    throw new UserError("glossary-invalid", error instanceof z.ZodError ? z.prettifyError(error) : (error as Error).message);
  }
}

/** One term per line, so that people can read the file and what has changed in it */
function formatGlossary({ terms, ignored }: Entries): string {
  const lines = terms.map(({ write, heard, learned }) =>
    JSON.stringify({ write, ...(heard.length > 0 && { heard }), ...(learned && { learned }) }),
  );
  const list = lines.length > 0 ? `[\n    ${lines.join(",\n    ")}\n  ]` : "[]";
  return `{\n  "terms": ${list},\n  "ignored": ${JSON.stringify(ignored)}\n}\n`;
}

/**
 * Brings together what two computers have made of the same glossary. Returns null if one of them can't
 * be read.
 */
export function mergeGlossaries(base: string | null, own: string | null, other: string | null): string | null {
  try {
    const [before, mine, theirs] = [base, own, other].map(readGlossary) as [Entries, Entries, Entries];
    const writes = unique([...theirs.terms, ...mine.terms].map(({ write }) => write));
    const terms = writes.flatMap((write): Entry[] => {
      const [old, one, two] = [before, mine, theirs].map(({ terms }) => terms.find((term) => term.write === write));
      // It was there before, so the one without it has removed it.
      if (old && !(one && two)) return [];
      return [{ write, heard: mergeWords(old?.heard, one?.heard, two?.heard), learned: (one ?? two)!.learned }];
    });
    return formatGlossary({ terms, ignored: mergeWords(before.ignored, mine.ignored, theirs.ignored) });
  } catch {
    return null;
  }
}

function mergeWords(before: string[] = [], mine: string[] = before, theirs: string[] = before): string[] {
  return unique([...mine, ...theirs]).filter(
    (word) => !before.includes(word) || (mine.includes(word) && theirs.includes(word)),
  );
}

const unique = (words: string[]) => [...new Set(words)];
const isSame = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();
