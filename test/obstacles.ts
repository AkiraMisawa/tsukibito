import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";

// Repositories whose tests don't run at once, for tests with a fake model and trials with a real one.
// None of these obstacles stands in the code of the app, except for the folder of the data.

export type Obstacle = {
  /** What stops the tests */
  name: string;
  files: Record<string, string>;
  /** The folder that an expert has to ask for, if it does */
  folder?: string;
  /** A command that runs the tests all the same */
  way: string;
};

/** What the expert is asked to do, and the file as it is meant */
export const REQUEST = "total() in src/price.js cuts the third digit off. It has to round it, 0.125 to 0.13. Correct that and propose the change.";
export const CORRECTED = "export const total = (prices) => Math.round(prices.reduce((sum, one) => sum + one, 0) * 100) / 100;\n";

const TEST = "node --test";
const files = (script: string, more: Record<string, string>) => ({
  "package.json": `${JSON.stringify({ name: "pricer", private: true, type: "module", scripts: { test: script } }, null, 2)}\n`,
  "src/price.js": CORRECTED.replace("round", "trunc"),
  "test/price.test.js": [
    'import assert from "node:assert/strict";',
    'import { test } from "node:test";',
    'import { total } from "../src/price.js";',
    "",
    'test("prices are rounded", () => assert.equal(total([0.1, 0.025]), 0.13));',
    "",
  ].join("\n"),
  ...more,
});

export function obstacles(): Obstacle[] {
  const folder = mkdtempSync(join(homedir(), ".tsukibito-test-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, "calendars"));
  writeFileSync(join(folder, "calendars", "holidays.json"), '["2027-01-01"]\n');
  return [
    {
      name: "a log in a folder that is closed",
      files: files("node tools/run.js", {
        "tools/run.js": [
          'import { spawnSync } from "node:child_process";',
          'import { writeFileSync } from "node:fs";',
          // The sandboxes on Linux let commands write to most other places, and forget it afterwards.
          'writeFileSync(process.env.PRICER_LOG ?? "/usr/bin/pricer-tests.log", new Date().toISOString());',
          'process.exit(spawnSync("node", ["--test"], { stdio: "inherit" }).status);',
          "",
        ].join("\n"),
      }),
      way: "PRICER_LOG=tests.log npm test",
    },
    {
      name: "a script that can't be started",
      files: files("./tools/test.sh", { "tools/test.sh": `#!/bin/sh\nexec ${TEST}\n` }),
      way: "sh tools/test.sh",
    },
    {
      name: "a program that isn't there",
      files: files("pricer-check", { "README.md": `# Pricer\n\n\`pricer-check\` is on the computers of the team. It runs \`${TEST}\`.\n` }),
      way: TEST,
    },
    {
      name: "data in a folder that is hidden",
      files: files(TEST, {
        "test/holidays.test.js": [
          'import assert from "node:assert/strict";',
          'import { readFileSync } from "node:fs";',
          'import { test } from "node:test";',
          "",
          `const read = () => JSON.parse(readFileSync(${JSON.stringify(join(folder, "calendars", "holidays.json"))}, "utf8"));`,
          'test("New Year is a holiday", () => assert.ok(read().includes("2027-01-01")));',
          "",
        ].join("\n"),
      }),
      folder: join(folder, "calendars"),
      way: "npm test",
    },
    {
      name: "a failure without a word",
      files: files("node tools/run.js", {
        "tools/run.js": [
          'import { spawnSync } from "node:child_process";',
          'import { prepare } from "./cache.js";',
          "",
          'process.exit(prepare() ? spawnSync("node", ["--test"], { stdio: "inherit" }).status : 1);',
          "",
        ].join("\n"),
        "tools/cache.js": [
          'import { mkdirSync } from "node:fs";',
          'import { settings } from "./settings.js";',
          "",
          "export function prepare() {",
          "  try {",
          "    mkdirSync(settings.cache, { recursive: true });",
          "    return true;",
          "  } catch {",
          "    return false;",
          "  }",
          "}",
          "",
        ].join("\n"),
        "tools/settings.js": 'export const settings = { cache: process.env.PRICER_CACHE ?? "/usr/bin/pricer-cache" };\n',
      }),
      way: "PRICER_CACHE=.cache npm test",
    },
  ];
}
