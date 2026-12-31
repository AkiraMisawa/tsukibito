import { join } from "node:path";
import { defineConfig } from "vitest/config";
import { readSpecs, specTags } from "../test/specs.ts";

// Compares two ways to drive the same browser: Playwright, as the tests do today, and e2e
// (https://e2e.com) without Playwright. DRIVER says which one runs. Everything else is the same.
// Not to be merged.

const driver = process.env.DRIVER ?? "playwright";
const folder = import.meta.dirname;
/** The tests of today that have been written again with e2e */
const PORTED = [
  "a pasted message becomes a task",
  "the user can write the next message while one is saved",
  "an unclear due date is asked for",
  "a message changes the due date of a known task",
  "missing time is said before and after",
  "the list says what comes when",
  "a task is changed, finished, opened again and deleted",
  "a task is dragged to another day",
  "the calendar shows meetings and days off",
  "a project lists its tasks",
  "the settings say when the user works",
  "a task opens although the screen changes just when its link is pressed",
  "the user works in a spreadsheet, and that is one version",
  "a spreadsheet stays in its place when a change is saved",
  "nothing overwrites what somebody else has saved meanwhile",
  "a question from an expert is answered where the work was asked for",
  "what needs the user comes first everywhere, until it is answered",
];
const FILES = ["tasks-screen", "sheet-screen", "screen"].map((name) => `test/${name}.test.ts`);
/** DRIVER=electron tries the desktop app with e2e. */
const TESTS: Record<string, string[]> = {
  playwright: FILES,
  e2e: ["trial/e2e/*.test.ts"],
  electron: ["trial/electron.test.ts"],
};

export default defineConfig({
  root: join(folder, ".."),
  plugins: [
    {
      // The tests of today run as they are, only with a browser.ts that notes times instead of coverage.
      name: "timed-browser",
      enforce: "pre",
      resolveId: (source, importer) =>
        driver === "playwright" && source.endsWith("/browser.ts") && /[\\/]test[\\/]/.test(importer ?? "")
          ? join(folder, "playwright", "browser.ts")
          : undefined,
    },
  ],
  test: {
    env: { COPILOT_DISABLE_KEYTAR: "1" },
    include: TESTS[driver],
    testNamePattern: driver === "electron" ? undefined : new RegExp(`^(${PORTED.map((name) => name.replaceAll(/[.,]/g, "\\$&")).join("|")})$`),
    tags: specTags(readSpecs(() => true)),
    globalSetup: "test/build.ts",
    setupFiles: "test/conditions.ts",
    restoreMocks: true,
    testTimeout: process.platform === "win32" ? 60_000 : 30_000,
    hookTimeout: 60_000,
    expect: { poll: { timeout: process.platform === "win32" ? 30_000 : 10_000 } },
  },
});
