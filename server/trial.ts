import { execFile } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enclose, type View } from "./ownSandbox.ts";
import { CACHES, searchPath, secretVariables } from "./sandbox.ts";

/** What a program has said, and how it ended */
export type Trial = { code: number; output: string };

/** A program that takes longer than this has started. */
const LIMIT_MS = 10_000;
/** Makes the shell answer with 126 or 127 if the program can't be started. */
const START = ["/bin/sh", "-c", 'exec "$0" "$@"'];

/**
 * Starts a program as a command in the sandbox would, to see whether it can. It can't write or reach
 * anybody. Returns null where this computer has no sandbox.
 */
export async function tryProgram(path: string, args: string[], view: View): Promise<Trial | null> {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "tsukibito-trial-")));
  try {
    const start = (command: string[]) => enclose(command, { ...view, writable: [folder] });
    const nothing = start(["/bin/sh", "-c", ":"]);
    if (!nothing || (await run(nothing, folder)).code !== 0) return null;
    return await run(start([...START, path, ...args])!, folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function run([program, ...args]: string[], folder: string): Promise<Trial> {
  const caches = Object.entries(CACHES).map(([name, place]) => [name, join(folder, place)]);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...Object.fromEntries(caches),
    ...{ PATH: searchPath().join(":"), TMPDIR: folder },
  };
  for (const name of secretVariables()) delete env[name];
  return new Promise((resolve) => {
    const { stdin } = execFile(program!, args, { cwd: folder, env, timeout: LIMIT_MS }, (error, ...outputs) => {
      const output = outputs.join("\n");
      // This is the name of an error if there is no such program, and null once the time is up.
      const code = error?.code ?? 0;
      resolve({ code: typeof code === "string" ? 127 : code, output });
    });
    // Some wait for something to do.
    stdin?.end();
  });
}
