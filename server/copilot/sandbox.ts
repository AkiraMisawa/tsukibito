import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { CopilotClient, SandboxConfig } from "@github/copilot-sdk";
import { isInside } from "../permissions.ts";
import { secretVariables, type Workspace } from "../sandbox.ts";

/** Whether the SDK can run commands in a sandbox on this computer */
export async function hasSandbox(client: CopilotClient): Promise<boolean> {
  return (await client.rpc.sandbox.getHostSupport()).supported;
}

export function sandboxConfig({ directory, readable, programs, hidden }: Workspace): SandboxConfig {
  // The SDK itself hides the home folder of the user, except for programs and their caches.
  const deniedPaths = hidden
    .filter((folder) => folder !== homedir())
    .flatMap((folder) => around([directory, ...readable], folder));
  // The SDK opens the usual places of programs by itself, but not these.
  const places = [...programs, "/nix/store"].filter((path) => existsSync(path));
  return {
    enabled: true,
    // Lets a command ask to leave the sandbox, which permissions.ts passes on to the user.
    allowBypass: true,
    addCurrentWorkingDirectory: false,
    // They work outside of the copies, and ask for permission before each call.
    sandboxMcpServers: false,
    userPolicy: {
      filesystem: { readwritePaths: [directory], readonlyPaths: [...readable, ...places], deniedPaths },
      network: { allowOutbound: false, allowLocalNetwork: false },
    },
    credentials: {
      envVars: Object.fromEntries(secretVariables().map((name) => [name, { injectHosts: NOWHERE }])),
    },
  };
}

/** Commands get something else instead of the value, which the SDK would replace only there. */
const NOWHERE = ["nowhere.invalid"];

/** Everything in a folder except for some paths. The SDK can't open a path inside a denied one. */
function around(open: string[], folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (open.some((one) => isInside(path, one))) return [];
    return open.some((one) => isInside(one, path)) ? around(open, path) : [path];
  });
}
