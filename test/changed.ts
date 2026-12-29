// Repeats the tests that a branch changes, first as they are, then under each of the conditions in
// test/conditions.ts. So no test gets in that passes only most of the time, or only on some days.
// `npm run test:changed` compares with origin/main, or with the commit in BASE. Behind `--` it takes the
// files to look at, instead of all.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { affectedTests, changedLines } from "./affected.ts";
import { CONDITIONS } from "./conditions.ts";

const ROOT = join(import.meta.dirname, "..");
const VITEST = join(ROOT, "node_modules", "vitest", "vitest.mjs");
/** How many tests run as they are, counted with their repeats. The fewer tests, the more repeats */
const RUNS = 200;
const [LEAST_REPEATS, MOST_REPEATS] = [3, 20];
/** The conditions make tests slower. How long one takes is not what they are about. */
const TIMEOUT_MS = 180_000;

const git = (...args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();

const base = git("merge-base", process.env.BASE || "origin/main", "HEAD");
const given = process.argv.slice(2);
const files = git("diff", "--name-only", base, "--", ...(given.length > 0 ? given : ["test/*.test.ts"]))
  .split("\n")
  .filter((file) => file && existsSync(join(ROOT, file)));
const tests = files.flatMap((file) => {
  const changed = changedLines(git("diff", "--unified=0", base, "--", file));
  return affectedTests(readFileSync(join(ROOT, file), "utf8"), changed);
});

const failed: string[] = [];

function run(title: string, args: string[], env: NodeJS.ProcessEnv = {}): void {
  console.log(`\nThe ${tests.length} changed tests, ${title}`);
  // Without the reporters that ask for all tests
  const reporters = process.env.GITHUB_ACTIONS ? ["default", "github-actions"] : ["default"];
  const options = [
    "--coverage.enabled=false",
    `--testNamePattern=${tests.join("|")}`,
    ...reporters.map((name) => `--reporter=${name}`),
  ];
  const { status } = spawnSync(process.execPath, [VITEST, "run", ...options, ...args, ...files], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: "inherit",
  });
  if (status !== 0) failed.push(title);
}

if (tests.length > 0) {
  const repeats = Math.min(MOST_REPEATS, Math.max(LEAST_REPEATS, Math.round(RUNS / tests.length)));
  run(`${repeats} times`, [`--repeats=${repeats - 1}`]);
  for (const name of Object.keys(CONDITIONS)) {
    // The computers of GitHub are on UTC, where a mistake with time zones doesn't show.
    const env = { TEST_CONDITION: name, TZ: "Asia/Tokyo" };
    run(`with TEST_CONDITION=${name}`, [`--testTimeout=${TIMEOUT_MS}`], env);
  }
}
if (failed.length > 0) {
  console.error(`\nChanged tests failed ${failed.join(", ")}.`);
  console.error('Correct the cause instead of running them again. See "Stable tests" in AGENTS.md.');
  process.exitCode = 1;
}
