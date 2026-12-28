import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { CACHES, programFolders, searchPath, secretVariables, without, type Workspace } from "../sandbox.ts";

const run = promisify(execFile);

/** Whether Claude Code can run commands in a sandbox on this computer. It can't on Windows. */
export async function hasSandbox(): Promise<boolean> {
  if (process.platform !== "linux") return process.platform === "darwin";
  try {
    // What it uses on Linux. It makes one sandbox inside of another, which Ubuntu doesn't allow by
    // itself. Then every command would fail.
    const outer = ["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--unshare-net"];
    await run("bwrap", [...outer, "unshare", "--map-root-user", "true"]);
    await run("socat", ["-V"]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Claude Code runs this before each command. The sandbox closes the home folder of the user, where
 * npm and others have their caches. On macOS they fail then, and on Linux they start from nothing.
 * The shell also starts with a PATH of its own there, because it can't read the settings of the user.
 */
export function beforeCommands(env: NodeJS.ProcessEnv = process.env): string {
  const path = searchPath(env).join(":").replaceAll("'", "'\\''");
  const caches = Object.entries(CACHES).map(([name, folder]) => `${name}="$TMPDIR/${folder}"`);
  return `if [ -n "$SANDBOX_RUNTIME" ]; then
  export PATH='${path}':"$PATH"
  export ${caches.join(" ")}
fi
`;
}

/** `cwd` is the folder of the expert. */
export function sandboxOptions(workspace: Workspace, cwd: string) {
  const { directory, readable, programs, hidden, closed } = workspace;
  const usual = programFolders().flatMap((folder) => without(closed, folder));
  return {
    enabled: true,
    // Fails rather than running commands without it.
    failIfUnavailable: true,
    // To leave it, a command has to ask, which permissions.ts passes on to the user.
    allowUnsandboxedCommands: true,
    filesystem: {
      allowWrite: [directory],
      // Otherwise commands could write there without asking.
      denyWrite: [cwd],
      denyRead: [...hidden, ...closed],
      allowRead: [directory, ...readable, ...programs, ...usual],
    },
    // Without `network`, it asks for every site, and nothing on this computer can be reached.
    credentials: {
      preset: "standard",
      envVars: secretVariables().map((name) => ({ name, mode: "deny" as const })),
    },
  } satisfies Options["sandbox"];
}
