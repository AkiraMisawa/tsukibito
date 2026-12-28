import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CACHES, searchPath, secretVariables } from "./sandbox.ts";

/** What a command in the sandbox can see: everything but the hidden folders, except for the open ones */
export type View = { hidden: string[]; open: string[] };

/** What a program has said, and how it ended */
export type Trial = { code: number; output: string };

/** A program that takes longer than this has started. */
const LIMIT_MS = 10_000;
/** Makes the shell answer with 126 or 127 if the program can't be started. */
const START = ["/bin/sh", "-c", 'exec "$0" "$@"'];

/**
 * Starts a program as a command in the sandbox would, to see whether it can. The sandboxes of the
 * SDKs are there for a model only, so this is a similar one, in which the program can't write or
 * reach anybody. Returns null where this computer has none.
 */
export async function tryProgram(path: string, args: string[], view: View): Promise<Trial | null> {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "tsukibito-trial-")));
  try {
    const wrap = { linux: inBubblewrap, darwin: inSeatbelt }[process.platform as string];
    if (!wrap || (await run(wrap(["/bin/sh", "-c", ":"], view, folder), folder)).code !== 0) return null;
    return await run(wrap([...START, path, ...args], view, folder), folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function inBubblewrap(command: string[], { hidden, open }: View, folder: string): string[] {
  return [
    ...["bwrap", "--die-with-parent", "--unshare-net", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc"],
    ...hidden.filter((path) => existsSync(path)).flatMap((path) => {
      return statSync(path).isDirectory() ? ["--tmpfs", path] : ["--ro-bind", "/dev/null", path];
    }),
    ...open.flatMap((path) => ["--ro-bind", path, path]),
    ...["--bind", folder, folder, "--"],
    ...command,
  ];
}

/** The last rule that fits counts. */
function inSeatbelt(command: string[], { hidden, open }: View, folder: string): string[] {
  const paths = [folder, ...hidden, ...open];
  const place = (path: string) => `(subpath (param "P${paths.indexOf(path)}"))`;
  const rules = [
    ...["(version 1)", "(allow default)", "(deny network*)", "(deny file-write*)"],
    ...hidden.map((path) => `(deny file-read* ${place(path)})`),
    // Programs look at every folder on the way to their own.
    "(allow file-read-metadata (vnode-type DIRECTORY))",
    ...open.map((path) => `(allow file-read* ${place(path)})`),
    `(allow file-read* file-write* ${place(folder)} (subpath "/dev"))`,
  ];
  const values = paths.flatMap((path, index) => ["-D", `P${index}=${path}`]);
  return ["sandbox-exec", ...values, "-p", rules.join(""), ...command];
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
