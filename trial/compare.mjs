import { spawnSync } from "node:child_process";
import { appendFileSync, globSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// Runs the same tests with each variant in turn, on one computer, and says how long they took.
// node trial/compare.mjs <file for the times> <rounds> <workers> [variant...]

const [times, rounds, workers, ...chosen] = process.argv.slice(2);
const browsers = process.env.E2E_BROWSERS_PATH ?? join(homedir(), ".cache", "e2e", "browsers");
const [SHELL_PATH] = globSync(join(browsers, "chromium-headless-shell-*", "*", "chrome-headless-shell{,.exe}"));
if (!SHELL_PATH) throw new Error(`No browser of e2e in ${browsers}`);
const VARIANTS = {
  // As the tests run today: Playwright with Google Chrome
  "playwright+chrome": { DRIVER: "playwright" },
  // With the browser that e2e uses, so that only the driver differs
  "playwright+shell": { DRIVER: "playwright", CHROME_PATH: SHELL_PATH },
  // Looks as often as e2e while it waits
  "playwright+chrome+quick": { DRIVER: "playwright", QUICK: "1" },
  "e2e+shell": { DRIVER: "e2e" },
};
const names = chosen.length ? chosen : Object.keys(VARIANTS);
writeFileSync(times, "");

for (let round = 0; round < Number(rounds); round++) {
  // What runs first is slower on some computers, so each one is first in turn.
  for (const [at] of names.entries()) {
    const variant = names[(at + round) % names.length];
    const begun = performance.now();
    const vitest = join("node_modules", "vitest", "vitest.mjs");
    const args = [vitest, "run", "--config", "trial/vitest.config.ts", `--maxWorkers=${workers}`, "--reporter=dot"];
    const env = { ...process.env, ...VARIANTS[variant], TIMES: times, VARIANT: variant, ROUND: round, E2E_TELEMETRY_DISABLED: "1" };
    const { status, stdout, stderr } = spawnSync(process.execPath, args, { env, encoding: "utf8", maxBuffer: 2 ** 28 });
    const ms = Math.round(performance.now() - begun);
    appendFileSync(times, `${JSON.stringify({ variant, round, part: "run", name: "", ms, passed: status === 0 })}\n`);
    console.log(`round ${round} ${variant}: ${(ms / 1000).toFixed(1)} s, ${status === 0 ? "passed" : "FAILED"}`);
    if (status !== 0) console.log(`${stdout}\n${stderr}`.split("\n").filter((line) => !/^\s*$/.test(line)).slice(-120).join("\n"));
  }
}

const lines = readFileSync(times, "utf8").trim().split("\n").map((line) => JSON.parse(line));
const median = (numbers) => {
  const sorted = numbers.toSorted((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};
const of = (variant, part, name) => lines.filter((l) => l.variant === variant && l.part === part && (name === undefined || l.name === name));
const tests = [...new Set(lines.filter((l) => l.part === "test").map((l) => l.name))];
const table = names.map((variant) => ({
  variant,
  "run (s)": (median(of(variant, "run").map((l) => l.ms)) / 1000).toFixed(1),
  "tests (s)": (tests.reduce((sum, name) => sum + median(of(variant, "test", name).map((l) => l.ms)), 0) / 1000).toFixed(2),
  "cpu of tests (s)": (tests.reduce((sum, name) => sum + median(of(variant, "test", name).map((l) => l.cpu)), 0) / 1000).toFixed(2),
  "launch (ms)": median(of(variant, "launch").map((l) => l.ms)),
  "page (ms)": median(of(variant, "page").map((l) => l.ms)),
  "close (ms)": median(of(variant, "close").map((l) => l.ms)),
  "quit (ms)": median(of(variant, "quit").map((l) => l.ms)),
  failed: `${of(variant, "test").filter((l) => !l.passed).length} of ${of(variant, "test").length}`,
}));
console.table(table);
console.table(
  tests.map((name) => ({
    test: name.slice(0, 50),
    ...Object.fromEntries(names.map((variant) => [variant, Math.round(median(of(variant, "test", name).map((l) => l.ms)))])),
  })),
);
