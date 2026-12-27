import { posix } from "node:path";
import { parse } from "yaml";
import { FRONT_MATTER } from "./experts.ts";
import type { Repositories } from "./repositories.ts";
import type { Repository } from "./repositoryAddress.ts";

/** What a repository says about reviews and about its code */
export type RepositoryRules = {
  /** What REVIEW.md says for the changed files */
  reviews: { path: string; text: string }[];
  /** Other files with rules for the changed files */
  rules: string[];
  skills: { path: string; description: string }[];
  /** Guidelines and what describes the design. Folders with many of them end with a slash */
  documents: string[];
  /** The settings of linters and of other tools that check code without a model */
  linters: string[];
};

/** Claude and Copilot take them for reviews, too. */
const REVIEW = "REVIEW.md";
const RULES = ["AGENTS.md", "CLAUDE.md"];
const COPILOT = ".github/copilot-instructions.md";
const INSTRUCTIONS = /^\.github\/instructions\/.*\.instructions\.md$/;
const SKILL = /^\.(github|claude|agents)\/skills\/[^/]+\/SKILL\.md$/;
/** Such as docs/code-review.md and docs/review_checklist.md */
const ABOUT_REVIEWS = /(^|\/)(code[-_]?)?review(s|ing)?([-_]?(guide|guidelines|checklist|rules|standards))?\.md$/i;
const DOCUMENT =
  /(^|\/)((architecture|design|decisions|adrs?|guidelines|conventions|standards)\/.*|[^/]*(architecture|contributing|guideline|style-?guide|convention|coding-?standard|design|decision)[^/]*)\.(md|mdx|rst|adoc|txt)$/i;
/** What exists for such tools only, for many languages */
const LINTER = new RegExp(
  `(^|/)(${[
    String.raw`\.pre-commit-config\.yaml|lefthook\.ya?ml|\.semgrep\.ya?ml|\.gitleaks\.toml|\.editorconfig`,
    String.raw`\.eslintrc(\.\w+)?|(eslint|prettier|stylelint)\.config\.\w+|\.(prettier|stylelint)rc(\.\w+)?`,
    String.raw`biome\.jsonc?|\.oxlintrc\.json|\.dependency-cruiser\.\w+|tsconfig\.json`,
    String.raw`\.?ruff\.toml|\.flake8|\.?pylintrc|\.?mypy\.ini|pyrightconfig\.json|\.importlinter`,
    String.raw`\.clang-(tidy|format)|\.globalconfig|Directory\.Build\.props|BannedSymbols\.txt|stylecop\.json`,
    String.raw`checkstyle\.xml|pmd\.xml|\.golangci\.ya?ml|\.?(clippy|rustfmt)\.toml`,
  ].join("|")})$`,
);
/** These have settings for much else, too. */
const MIXED = /(^|\/)(pyproject\.toml|setup\.cfg|tox\.ini|package\.json)$/;
const LINTER_INSIDE =
  /^\[(tool\.)?(ruff|mypy|pylint|flake8|black|pyright|importlinter)\b|"(lint|typecheck|type-check)[\w:-]*"\s*:|"eslintConfig"\s*:/m;
const FOREIGN = /(^|\/)(node_modules|vendor|third_party)\//;

/** Of one REVIEW.md. The SDK of Copilot shows about 20,000 characters of a result at once. */
const MAX_TEXT = 8_000;
const MAX_SKILLS = 30;
const MAX_DOCUMENTS = 30;
const MAX_LINTERS = 30;
/** With more of them than this, only their folder is named. */
const MAX_PER_FOLDER = 5;

/** Reads them as they are in a commit, for a change of these files. */
export async function readRules(
  repositories: Repositories,
  repository: Repository,
  { commit, changed }: { commit: string; changed: string[] },
): Promise<RepositoryRules> {
  const files = (await repositories.filesAt(repository, commit)).filter((path) => !FOREIGN.test(path));
  const known = new Set(files);
  const read = (path: string) => repositories.readAt(repository, commit, path);
  const above = [...new Set(changed.flatMap(foldersAbove))].sort();
  const isAbove = (path: string) => above.includes(path.slice(0, path.lastIndexOf("/") + 1));
  const named = (names: string[]) =>
    above.flatMap((folder) => names.map((name) => folder + name)).filter((path) => known.has(path));

  const [reviews, instructions, skills, linters] = await Promise.all([
    Promise.all(named([REVIEW]).map(async (path) => ({ path, text: shorten(await read(path)) }))),
    Promise.all(
      files
        .filter((path) => INSTRUCTIONS.test(path))
        .map(async (path) => (isFor(headerOf(await read(path)), changed) ? path : [])),
    ),
    Promise.all(
      files
        .filter((path) => SKILL.test(path))
        .slice(0, MAX_SKILLS)
        .map(async (path) => ({ path, description: String(headerOf(await read(path)).description ?? "") })),
    ),
    Promise.all(
      files
        .filter((path) => (LINTER.test(path) || MIXED.test(path)) && isAbove(path))
        .map(async (path) => (LINTER.test(path) || LINTER_INSIDE.test(await read(path)) ? path : [])),
    ),
  ]);
  const rules = [
    ...named(RULES),
    ...(known.has(COPILOT) ? [COPILOT] : []),
    ...instructions.flat(),
    ...files.filter((path) => ABOUT_REVIEWS.test(path) && posix.basename(path) !== REVIEW),
  ];
  const documents = files.filter((path) => DOCUMENT.test(path) && !SKILL.test(path) && !rules.includes(path));
  return {
    ...{ reviews, rules, skills },
    documents: byFolder(documents).slice(0, MAX_DOCUMENTS),
    linters: linters.flat().slice(0, MAX_LINTERS),
  };
}

/** The folders that a file is in, from the top. The top is "". */
function foldersAbove(path: string): string[] {
  const names = path.split("/").slice(0, -1);
  return ["", ...names.map((_, index) => `${names.slice(0, index + 1).join("/")}/`)];
}

/** Whether instructions for Copilot are for one of these files, and for reviews at all */
function isFor({ applyTo, excludeAgent }: Record<string, unknown>, changed: string[]): boolean {
  if (String(excludeAgent).includes("code-review")) return false;
  const patterns = String(applyTo ?? "").split(",").map((pattern) => pattern.trim()).filter(Boolean);
  return patterns
    .map((pattern) => (pattern.includes("/") ? pattern : `**/${pattern}`))
    .some((pattern) => changed.some((path) => posix.matchesGlob(path, pattern)));
}

function headerOf(text: string): Record<string, unknown> {
  const [, header = ""] = FRONT_MATTER.exec(text) ?? [];
  try {
    return parse(header) ?? {};
  } catch {
    // The mistake is the repository's. The agent can still read the file.
    return {};
  }
}

function shorten(text: string): string {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n(The rest is too long to show here)` : text.trim();
}

function byFolder(paths: string[]): string[] {
  const folders = Object.groupBy(paths, (path) => `${posix.dirname(path)}/`);
  return Object.entries(folders).flatMap(([folder, inside]) => {
    return inside!.length > MAX_PER_FOLDER ? folder : inside!;
  });
}
