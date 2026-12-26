import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Reporter, TestCase, TestModule, Vitest } from "vitest/node";

const SPEC_LINE = /^- \*\*([A-Z]+-\d+)\*\* (.+)$/gm;
const MARKS = { passed: "✅", failed: "❌", missing: "⚠️ no test" };

type Spec = { id: string; text: string };

/** Reads the lines of SPEC.md that this kind of test is responsible for. */
export function readSpecs(isMine: (id: string) => boolean): Spec[] {
  const text = readFileSync(join(import.meta.dirname, "..", "SPEC.md"), "utf8");
  return [...text.matchAll(SPEC_LINE)]
    .map(([, id, text]) => ({ id: id!, text: text! }))
    .filter(({ id }) => isMine(id));
}

/** Defines the tags that tests may use. A tag that is neither here nor in SPEC.md makes the test fail. */
export function specTags(specs: Spec[]) {
  const repo = { name: "repo", description: "A rule for the code base, not a promise of the app" };
  return [...specs.map(({ id, text }) => ({ name: id, description: text })), repo];
}

/**
 * Fails the run when a line of SPEC.md has no passing test, or a test names no line, and lists the
 * results on GitHub.
 */
export class SpecReporter implements Reporter {
  readonly #specs: Spec[];
  #vitest!: Vitest;

  constructor(specs: Spec[]) {
    this.#specs = specs;
  }

  onInit(vitest: Vitest): void {
    this.#vitest = vitest;
  }

  async onTestRunEnd(modules: readonly TestModule[]): Promise<void> {
    if (await isPartial(this.#vitest, modules)) return;
    const tests = modules.flatMap((module) => [...module.children.allTests()]);
    const results = this.#specs.map((spec) => ({ ...spec, result: judge(spec.id, tests) }));

    const missing = results.filter(({ result }) => result === "missing");
    if (missing.length > 0) {
      const lines = missing.map(({ id, text }) => `  ${id} ${text}`);
      this.#vitest.logger.error(`No test ran for these lines of SPEC.md:\n${lines.join("\n")}\n`);
      process.exitCode = 1;
    }

    const untagged = tests.filter(({ tags }) => tags.length === 0);
    if (untagged.length > 0) {
      const lines = untagged.map(({ module, fullName }) => `  ${module.relativeModuleId} ${fullName}`);
      this.#vitest.logger.error(`These tests name no line of SPEC.md in their tags:\n${lines.join("\n")}\n`);
      process.exitCode = 1;
    }

    const { GITHUB_STEP_SUMMARY } = process.env;
    if (!GITHUB_STEP_SUMMARY) return;
    const rows = results.map(({ id, text, result }) => `| ${id} | ${text} | ${MARKS[result]} |`);
    const table = ["| | SPEC.md | |", "| --- | --- | --- |", ...rows].join("\n");
    appendFileSync(GITHUB_STEP_SUMMARY, `${table}\n`);
  }
}

/** Whether only some of the tests have run. That says nothing about what the others check. */
export async function isPartial(vitest: Vitest, modules: readonly TestModule[]): Promise<boolean> {
  const { config } = vitest;
  if (config.testNamePattern || config.tagsFilter?.length) return true;
  return modules.length < (await vitest.globTestSpecifications()).length;
}

function judge(id: string, tests: TestCase[]): keyof typeof MARKS {
  const states = tests.filter(({ tags }) => tags.includes(id)).map((test) => test.result().state);
  if (states.includes("failed")) return "failed";
  return states.includes("passed") ? "passed" : "missing";
}
