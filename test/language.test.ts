import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { languages, locales, pickLanguage } from "../shared/locales/index.ts";

/** The only places for text in other languages. See AGENTS.md */
const MULTILINGUAL = /^(shared\/locales\/|test\/multilingual\.ts$)/;
const NON_LATIN_LETTER = /(?!\p{Script=Latin})\p{Letter}/u;

test("keeps the code base in English", { tags: ["repo"] }, () => {
  const listed = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"]);
  const files = listed.toString().trim().split("\n");
  expect(files).toContain("AGENTS.md");
  const found = files
    .filter((path) => !MULTILINGUAL.test(path) && existsSync(path))
    .flatMap((path) =>
      readFileSync(path, "utf8")
        .split("\n")
        .flatMap((line, index) => (NON_LATIN_LETTER.test(line) ? `${path}:${index + 1}` : [])),
    );
  expect(found).toEqual([]);
});

test("has every text in every language", { tags: ["SCREEN-5"] }, () => {
  const paths = (texts: object, prefix = ""): string[] =>
    Object.entries(texts).flatMap(([key, value]) =>
      typeof value === "object" ? paths(value, `${prefix}${key}.`) : `${prefix}${key}`,
    );
  for (const language of languages) expect(paths(locales[language])).toEqual(paths(locales.en));
});

test("follows the browser's languages and falls back to English", { tags: ["SCREEN-5"] }, () => {
  expect(pickLanguage(["fr-FR", "ja-JP", "en-US"])).toBe("ja");
  expect(pickLanguage(["fr"])).toBe("en");
});
