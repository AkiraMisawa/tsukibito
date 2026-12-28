import { existsSync } from "node:fs";
import { homedir } from "node:os";
import type { CopilotClient, SandboxConfig } from "@microsoft/copilot-sdk";
import { isInside } from "../permissions.ts";
import { openHome, secretVariables, without, type Workspace } from "../sandbox.ts";

/** Whether the SDK can run commands in a sandbox on this computer */
export async function hasSandbox(client: CopilotClient): Promise<boolean> {
  return (await client.rpc.sandbox.getHostSupport()).supported;
}

export function sandboxConfig(workspace: Workspace): SandboxConfig {
  const { directory, readable, programs, hidden, closed } = workspace;
  // The SDK itself hides the home folder of the user, except for programs and their caches.
  // It can't open a path inside of a denied one.
  const deniedPaths = [...hidden.filter((folder) => folder !== homedir()), ...closed].flatMap((folder) => {
    return without([directory, ...readable].filter((open) => isInside(open, folder)), folder);
  });
  // The SDK opens the usual places of programs by itself, but not these.
  const places = [...openHome(workspace), ...programs, "/nix/store"].filter((path) => existsSync(path));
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
