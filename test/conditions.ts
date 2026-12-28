import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { beforeEach } from "vitest";

// Lets the tests run under conditions that other computers and other days have, so that a test that
// can't take them fails before it is merged. test/changed.ts does that with the tests that a branch
// changes. Vitest loads this file before each file with tests.

type Condition = {
  /** How long the app waits before it answers the browser */
  delayMs?: number;
  /** Whether the model says everything at once, as if the app was slower than its reply */
  quickModel?: boolean;
  /** When every test begins, in local time */
  begins?: string;
};

export const CONDITIONS = {
  "slow-app": { delayMs: 400 },
  "quick-model": { quickModel: true },
  // A Sunday, so that the day, the week, the month and the year end during the test
  "last-minutes-of-a-year": { begins: "2028-12-31T23:50" },
  "working-day": { begins: "2029-01-03T10:00" },
} satisfies Record<string, Condition>;

const { TEST_CONDITION } = process.env;
if (TEST_CONDITION && !(TEST_CONDITION in CONDITIONS)) throw new Error(`Unknown: ${TEST_CONDITION}`);
export const condition: Condition = CONDITIONS[TEST_CONDITION as keyof typeof CONDITIONS] ?? {};

/**
 * How far the clock is ahead. The real time goes on for other processes, such as Copilot. What
 * compares their times with the clock can be checked only while this is 0.
 */
export let ahead = 0;

if (condition.begins) {
  const begins = new Date(condition.begins).getTime();
  const { now } = Date;
  const setClock = () => (ahead = begins - now());
  setClock();
  shiftClock(() => ahead);
  shiftFileTimes(now);
  beforeEach(setClock);
}

/** Moves the clock. The page of a browser test runs this function too. */
export function shiftClock(getAhead: () => number): void {
  const Real = Date;
  const { now } = Real;
  const moved = () => now() + getAhead();
  Real.now = moved;
  globalThis.Date = new Proxy(Real, {
    construct: (target, args, self) => Reflect.construct(target, args.length > 0 ? args : [moved()], self),
    apply: () => new Real(moved()).toString(),
  });
}

/** The clock of JavaScript has no fractions of a millisecond, and on Windows it is some milliseconds behind that of the files. */
export const CLOCK_LAG_MS = 50;

/** Moves the times of the files that the tests write, too. */
function shiftFileTimes(now: () => number): void {
  const began = now();
  const move = <Found>(found: Found): Found => {
    // Files that a test has given a time of their own keep it.
    if (!(found instanceof fs.Stats)) return found;
    for (const time of ["mtimeMs", "ctimeMs"] as const) {
      if (found[time] >= began && found[time] < now() + CLOCK_LAG_MS) found[time] += ahead;
    }
    return found;
  };
  const { statSync, lstatSync, promises } = fs;
  const { stat } = promises;
  Object.assign(fs, {
    statSync: (...given: Parameters<typeof statSync>) => move(statSync(...given)),
    lstatSync: (...given: Parameters<typeof lstatSync>) => move(lstatSync(...given)),
  });
  Object.assign(promises, { stat: async (...given: Parameters<typeof stat>) => move(await stat(...given)) });
  syncBuiltinESMExports();
}
