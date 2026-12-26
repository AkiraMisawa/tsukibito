import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Reporter, TestModule, Vitest } from "vitest/node";
import { parse } from "yaml";
import { z } from "zod";
import { isPartial } from "./specs.ts";

const ROOT = join(import.meta.dirname, "..");
const DIRECTORY = "docs/adr";
const MAIN = "origin/main";
const FILE_NAME = /^\d{4}-[a-z0-9-]+\.md$/;
const FORM = /^---\n(?<header>.*?)\n---\n\n(?<text># (?<title>[^\n]+)\n.*)$/s;

const headerSchema = z.union([
  z.strictObject({ date: z.iso.date(), governs: z.array(z.string()).min(1) }),
  z.strictObject({ date: z.iso.date(), replacedBy: z.string() }),
]);

export type Decision = {
  /** File name in docs/adr/ */
  file: string;
  title: string;
  /** What the decision governs: ids of SPEC.md, files and folders. None once it is replaced */
  governs: string[];
  replacedBy: string | null;
  /** All after the header, which never changes once it is on main */
  text: string;
};

export function decisionFiles(): string[] {
  return readdirSync(join(ROOT, DIRECTORY)).filter((name) => name !== "README.md");
}

/** Throws with the reason when the file doesn't have the form that docs/adr/README.md asks for. */
export function readDecision(file: string): Decision {
  if (!FILE_NAME.test(file)) throw new Error("The name must be like 0001-what-was-decided.md");
  return parseDecision(file, readFileSync(join(ROOT, DIRECTORY, file), "utf8"));
}

export function parseDecision(file: string, content: string): Decision {
  const { header, title, text } = FORM.exec(content.replaceAll("\r\n", "\n"))?.groups ?? {};
  if (!header || !title || !text) throw new Error("It must have a header, a title and sections");
  const { success, data } = headerSchema.safeParse(parse(header));
  if (!success) throw new Error("The header must have a date, and either governs or replacedBy");
  return {
    file: basename(file),
    title,
    governs: "governs" in data ? data.governs : [],
    replacedBy: "replacedBy" in data ? data.replacedBy : null,
    text: text.trim(),
  };
}

/**
 * The decisions on main when this branch left it, or last took it in. Throws when this copy of the
 * repository doesn't know main.
 */
export function acceptedDecisions(): Decision[] {
  const commit = git("merge-base", MAIN, "HEAD");
  const paths = git("ls-tree", "--name-only", commit, `${DIRECTORY}/`).split("\n");
  return paths
    .filter((path) => FILE_NAME.test(basename(path)))
    .map((path) => parseDecision(path, git("show", `${commit}:${path}`)));
}

/** After a full run, names the decisions that govern what this branch has changed. */
export class DecisionReporter implements Reporter {
  #vitest!: Vitest;

  onInit(vitest: Vitest): void {
    this.#vitest = vitest;
  }

  async onTestRunEnd(modules: readonly TestModule[]): Promise<void> {
    if (await isPartial(this.#vitest, modules)) return;
    const changed = changedSinceMain();
    const governing = decisionFiles()
      .map(readDecision)
      .flatMap(({ file, governs }) => {
        const touched = governs.filter((item) => changed.some((name) => isWithin(name, item)));
        return touched.length > 0 ? `  ${DIRECTORY}/${file} (${touched.join(", ")})` : [];
      });
    if (governing.length === 0) return;
    this.#vitest.logger.log(
      `These decisions govern what you changed. Make sure that they still hold:\n${governing.join("\n")}\n`,
    );
  }
}

/** Files, and ids of lines in SPEC.md, that differ from where this branch left main */
function changedSinceMain(): string[] {
  try {
    const files = git("diff", "--name-only", "--merge-base", MAIN);
    const added = git("ls-files", "--others", "--exclude-standard");
    const spec = git("diff", "--unified=0", "--merge-base", MAIN, "--", "SPEC.md");
    const ids = [...spec.matchAll(/^[-+]- \*\*([A-Z]+-\d+)\*\*/gm)].map(([, id]) => id!);
    return [...files.split("\n"), ...added.split("\n"), ...ids];
  } catch {
    return []; // A copy without main has nothing to compare with.
  }
}

function isWithin(name: string, item: string): boolean {
  return name === item || (item.endsWith("/") && name.startsWith(item));
}

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: "pipe" }).trim();
}
