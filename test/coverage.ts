import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { CoverageReport } from "monocart-coverage-reports";
import type { Reporter, Vitest } from "vitest/node";
import { isPartial } from "./specs.ts";

/** How many percent of the lines in each folder have to run in the tests */
const LEAST = { server: 97, shared: 97, web: 97 };

/** What the tools for coverage agree on: how often each statement of a file has run */
type FileCoverage = {
  path: string;
  statementMap: Record<string, { start: { line: number } }>;
  s: Record<string, number>;
};
type CoverageMap = Record<string, FileCoverage>;

/** Fails a full run of the tests when they leave out too much of the code. */
export class CoverageReporter implements Reporter {
  #vitest!: Vitest;

  onInit(vitest: Vitest): void {
    this.#vitest = vitest;
  }

  async onCoverage(coverage: unknown): Promise<void> {
    const vitest = this.#vitest;
    if (await isPartial(vitest, vitest.state.getTestModules())) return;
    const { webRoot, webCoverage } = vitest.getRootProject().getProvidedContext();
    const server = (coverage as { toJSON: () => CoverageMap }).toJSON();
    const files = [...linesOf(server), ...linesOf(await readWebCoverage(webRoot, webCoverage))];

    for (const [folder, least] of Object.entries(LEAST)) {
      const own = files.filter(({ path }) => path.startsWith(`${folder}/`));
      const lines = own.flatMap(({ lines }) => [...lines.values()]);
      const percent = (100 * lines.filter(Boolean).length) / lines.length;
      vitest.logger.log(`The tests run ${percent.toFixed(1)}% of the lines in ${folder}/`);
      if (percent >= least) continue;
      const missed = own.flatMap(({ path, lines }) => {
        const numbers = [...lines].flatMap(([line, hasRun]) => (hasRun ? [] : line));
        return numbers.length > 0 ? `  ${path}: ${numbers.join(", ")}` : [];
      });
      vitest.logger.error(
        `At least ${least}% are needed. These lines never ran:\n${missed.join("\n")}\n`,
      );
      process.exitCode = 1;
    }
  }
}

/** Finds out for every line of a file whether it has run. */
function linesOf(coverage: CoverageMap) {
  return Object.values(coverage).map(({ path, statementMap, s: counts }) => {
    const lines = new Map<number, boolean>();
    for (const [id, { start }] of Object.entries(statementMap)) {
      lines.set(start.line, lines.get(start.line) || counts[id]! > 0);
    }
    return { path: relative(process.cwd(), path).replaceAll(sep, "/"), lines };
  });
}

/** Counts a script in, also if no test ever loads it. */
function neverRun<Script extends { source: string }>(url: string, script: Script) {
  const ranges = [{ startOffset: 0, endOffset: script.source.length, count: 0 }];
  return { url, ...script, functions: [{ functionName: "", isBlockCoverage: true, ranges }] };
}

/** Adds up what the browser noted in each test, and finds the lines in the source for it. */
async function readWebCoverage(webRoot: string, folder: string): Promise<CoverageMap> {
  const outputDir = join(folder, "report");
  const report = new CoverageReport({
    outputDir,
    reports: ["json"],
    logging: "off",
    sourceFilter: "**/web/**",
  });
  const assets = join(webRoot, "assets");
  const scripts = new Map(
    readdirSync(assets)
      // The workers of the JSON editor have no source map. Nothing in them is ours.
      .filter((name) => existsSync(join(assets, `${name}.map`)))
      .map((name) => {
        const sourceMap = JSON.parse(readFileSync(join(assets, `${name}.map`), "utf8"));
        sourceMap.sources = sourceMap.sources.map((path: string) => resolve(assets, path));
        return [name, { source: readFileSync(join(assets, name), "utf8"), sourceMap }];
      }),
  );
  await report.add([...scripts].map(([name, script]) => neverRun(name, script)));
  for (const name of readdirSync(folder).filter((name) => name.endsWith(".json"))) {
    const entries: { url: string }[] = JSON.parse(readFileSync(join(folder, name), "utf8"));
    await report.add(
      entries.flatMap((entry) => {
        const script = scripts.get(basename(entry.url));
        return script ? { ...entry, ...script, url: basename(entry.url) } : [];
      }),
    );
  }
  await report.generate();
  return JSON.parse(readFileSync(join(outputDir, "coverage-final.json"), "utf8"));
}
