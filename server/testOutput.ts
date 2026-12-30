import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import { resolve } from "node:path";

/** Bytes at the end of an output, where test programs say how many tests have run */
const SUMMARY_BYTES = 64 * 1024;
export const COLOURS = /\x1b\[[\d;]*m/g;

/** The number in a text that comes before a word, or 0 */
const before = (text: string, word: string): number => Number(new RegExp(`(\\d+) ${word}`).exec(text)?.[1] ?? 0);

/** What test programs write at the end, and how many tests have run by that. Skipped ones haven't. */
const SUMMARIES: [RegExp, (found: RegExpMatchArray) => number][] = [
  // Vitest and Jest: "Tests  2 passed | 1 skipped (3)", "Tests:       1 skipped, 2 passed, 3 total"
  [/^ *Tests:? +(.*\d+ (?:passed|failed|skipped|todo)\b.*)$/gm, ([, all]) => before(all!, "passed") + before(all!, "failed")],
  [/^No test(?: file)?s found, exiting with code 0/gm, () => 0],
  // Node.js: "# pass 3". A file counts there, also if no test in it was wanted, which "1..0" says
  [/^[#\u2139] pass (\d+)$/gm, ([, passed]) => Number(passed)],
  [/^1\.\.0\n# Subtest: /gm, () => -1],
  // Playwright and Mocha: "  3 passed (2s)", "  3 passing (2s)", "  1 skipped", "  1 pending"
  [/^ +(\d+) pass(?:ed|ing) \(/gm, ([, passed]) => Number(passed)],
  [/^ +\d+ (?:skipped|pending)$/gm, () => 0],
  // pytest: "== 2 passed, 1 skipped in 0.02s =="
  [/^(?:=+ )?((?:\d+ \w+, )*\d+ \w+) in [\d.]+s\b/gm, ([, all]) => before(all!, "x?passed") + before(all!, "xfailed")],
  // unittest: "Ran 3 tests in 0.001s", then "OK (skipped=3)"
  [/^Ran (\d+) tests? in .*\s+OK(?: \(.*?skipped=(\d+))?/gm, ([, all, skipped = 0]) => Number(all) - Number(skipped)],
  // Go: "ok  pricer 0.1s", "ok  pricer 0.1s [no tests to run]", "?  pricer [no test files]"
  [/^ok +\t?\S+\t.*$/gm, ([line]) => (line.includes("[no tests to run]") ? 0 : 1)],
  [/^\?? *\t.*\[no test files\]$/gm, () => 0],
  // Cargo
  [/^test result: ok\. (\d+) passed/gm, ([, passed]) => Number(passed)],
  // .NET, with its newer and its older test platform: "  succeeded: 3", "Passed!  - Failed:     0, Passed:     3, Skipped:     0"
  [/^ +succeeded: (\d+)$/gm, ([, passed]) => Number(passed)],
  [/\bPassed: +(\d+), Skipped:/gm, ([, passed]) => Number(passed)],
  [/^No test (?:matches the given testcase filter|is available in)/gm, () => 0],
  // Maven: "Tests run: 3, Failures: 0, Errors: 0, Skipped: 1"
  [/\bTests run: (\d+), .*Skipped: (\d+)/gm, ([, all, skipped]) => Number(all) - Number(skipped)],
  // CTest and GoogleTest
  [/^\d+% tests passed, \d+ tests failed out of (\d+)/gm, ([, all]) => Number(all)],
  [/^No tests were found!!!/gm, () => 0],
  [/^\[ +PASSED +\] (\d+) tests?\./gm, ([, passed]) => Number(passed)],
];

/** Whether a test program says that not a single test has run. False if the output doesn't tell */
export function ranNoTest(output: string): boolean {
  const text = output.replace(COLOURS, "").replaceAll("\r\n", "\n");
  const counts = SUMMARIES.flatMap(([summary, count]) => [...text.matchAll(summary)].map(count));
  return counts.length > 0 && counts.reduce((sum, count) => sum + count) === 0;
}

/** Where a command writes its output. Only 2> isn't that. */
const INTO_FILE = /(?:&|\b1|[^\d>&])>{1,2} *(?:"([^"$`]+)"|'([^']+)'|([^\s"'$`;&|<>]+))/;

/** The end of what a command has written into a file instead of showing it, or nothing */
export function writtenBy(command: string, directory: string): string {
  const found = INTO_FILE.exec(command);
  const name = found?.[1] ?? found?.[2] ?? found?.[3];
  if (!name) return "";
  const path = resolve(directory, name);
  // Opening anything else, such as a pipe, could wait for ever.
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return "";
  const file = openSync(path, "r");
  try {
    const { size } = fstatSync(file);
    const end = Buffer.alloc(Math.min(size, SUMMARY_BYTES));
    readSync(file, end, 0, end.length, size - end.length);
    return end.toString("utf8");
  } finally {
    closeSync(file);
  }
}
