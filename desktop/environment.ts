import { execFileSync, type ExecFileSyncOptionsWithStringEncoding } from "node:child_process";

/**
 * macOS and Linux start apps without the PATH of the user's terminal, which the programs of MCP servers
 * need. So ask the user's shell for it.
 */
export function useShellPath(shell = process.env.SHELL ?? "/bin/zsh"): void {
  try {
    const options: ExecFileSyncOptionsWithStringEncoding & { detached: boolean } = {
      encoding: "utf8",
      timeout: 10_000,
      stdio: ["ignore", "pipe", "ignore"],
      // A shell that finds a terminal would wait until it may use it, for ever if the app runs behind another program.
      detached: true,
    };
    const variables = execFileSync(shell, ["-ilc", "/usr/bin/env"], options);
    const [, path] = /^PATH=(.+)$/m.exec(variables) ?? [];
    if (path) process.env.PATH = path;
  } catch (error) {
    console.error(`The PATH of ${shell} can't be read: ${(error as Error).message}`);
  }
}
