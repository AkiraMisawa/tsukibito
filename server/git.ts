import { spawn } from "node:child_process";

export type GitOptions = {
  directory?: string;
  /** Added to the environment of the app */
  env?: Record<string, string>;
  input?: string;
  /** The Git to run, if it isn't the one on the PATH */
  program?: string;
  /** Ends the Git that is running */
  signal?: AbortSignal;
  /** For commands that end with 1 to say something, such as that two commits conflict */
  allowsOne?: boolean;
};

/** Keeps Git Credential Manager from opening a window to sign in while nobody is waiting for it. */
export const QUIET = { GCM_INTERACTIVE: "never" };

export type GitOutput = { stdout: Buffer; stderr: string };

/** Runs the Git of the user, with their sign-ins and settings. Throws what Git says went wrong. */
export async function git(args: string[], options: GitOptions = {}): Promise<GitOutput> {
  const { directory, env, input = "", program = "git", signal, allowsOne = false } = options;
  const process = spawn(program, args, {
    cwd: directory,
    env: { ...gitEnv(), ...env },
    signal,
    windowsHide: true,
  });
  // Git can end before it has read everything. What it says about that is more useful.
  process.stdin.on("error", () => {});
  process.stdin.end(input);
  const ended = new Promise<number | null>((resolve, reject) => {
    process.on("error", reject);
    process.on("close", resolve);
  });
  const [stdout, stderr, code] = await Promise.all([
    process.stdout.toArray(),
    process.stderr.toArray(),
    ended,
  ]);
  const message = Buffer.concat(stderr).toString().trim();
  if (code !== 0 && !(allowsOne && code === 1)) throw new Error(message || `git ${args[0]} ended with ${code}`);
  return { stdout: Buffer.concat(stdout), stderr: message };
}

function gitEnv(): NodeJS.ProcessEnv {
  // Someone may start the app from a hook, where these name the repository of the hook.
  const others = Object.entries(process.env).filter(
    ([name]) => !/^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|COMMON_DIR|PREFIX)$/.test(name),
  );
  return {
    ...Object.fromEntries(others),
    // Fails instead of waiting for an answer in the terminal, where nobody looks.
    GIT_TERMINAL_PROMPT: "0",
    // An address such as "ext::sh -c ..." would start a command.
    GIT_ALLOW_PROTOCOL: "file:git:http:https:ssh",
  };
}
