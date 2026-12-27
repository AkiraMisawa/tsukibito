import { execFileSync } from "node:child_process";

/**
 * macOS starts apps without the PATH of the user's terminal, which the programs of MCP servers need.
 * So ask the user's shell for it.
 */
export function useShellPath(shell = process.env.SHELL ?? "/bin/zsh"): void {
  try {
    const variables = execFileSync(shell, ["-ilc", "/usr/bin/env"], {
      encoding: "utf8",
      timeout: 10_000,
      stdio: ["ignore", "pipe", "ignore"],
    });
    const [, path] = /^PATH=(.+)$/m.exec(variables) ?? [];
    if (path) process.env.PATH = path;
  } catch (error) {
    console.error(`The PATH of ${shell} can't be read: ${(error as Error).message}`);
  }
}
