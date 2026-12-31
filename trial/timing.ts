import { appendFileSync } from "node:fs";

/** Notes how long each part of a test took, as a line of JSON in the file that TIMES names. */
export type Part = "launch" | "page" | "test" | "close" | "quit";

export function note(part: Part, name: string, ms: number, more: object = {}): void {
  const { TIMES, VARIANT, ROUND } = process.env;
  if (!TIMES) return;
  const line = { variant: VARIANT, round: Number(ROUND), part, name, ms: Math.round(ms * 10) / 10, ...more };
  appendFileSync(TIMES, `${JSON.stringify(line)}\n`);
}

export async function timed<Result>(part: Part, name: string, work: () => Promise<Result>): Promise<Result> {
  const begun = performance.now();
  const result = await work();
  note(part, name, performance.now() - begun);
  return result;
}

let begun = 0;
let cpu = process.cpuUsage();
/** Call these right before and after the test itself. */
export function begin(): void {
  begun = performance.now();
  cpu = process.cpuUsage();
}
export function end(name: string, passed: boolean): void {
  const { user, system } = process.cpuUsage(cpu);
  note("test", name, performance.now() - begun, { cpu: Math.round((user + system) / 1000), passed });
}
