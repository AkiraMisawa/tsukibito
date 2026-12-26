import type { Texts } from "./locales/index.ts";

/** Something that went wrong, kept as a code so the UI can explain it in the user's language. */
export type Problem = {
  code: keyof Texts["problems"];
  /** Fills in the sentence: a file name, a reason and so on */
  detail?: string;
};

export function explain(texts: Texts, { code, detail = "" }: Problem): string {
  return texts.problems[code](detail);
}
