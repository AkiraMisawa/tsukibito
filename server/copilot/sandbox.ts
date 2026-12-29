import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { CopilotClient, SandboxConfig } from "@microsoft/copilot-sdk";
import { isInside } from "../permissions.ts";
import {
  beforeCommands,
  beforeCommandsOfWindows,
  CACHES,
  openHome,
  otherProgramFolders,
  programFolders,
  secretVariables,
  without,
  type Workspace,
} from "../sandbox.ts";

/** Whether the SDK can run commands in a sandbox on this computer */
export async function hasSandbox(client: CopilotClient): Promise<boolean> {
  return (await client.rpc.sandbox.getHostSupport()).supported;
}

/** Whether commands can be let to single sites. On Linux, that takes programs that few have */
export async function filtersSites(client: CopilotClient): Promise<boolean> {
  // On Windows, commands would reach the app, too.
  if (process.platform === "win32") return false;
  const { capabilities } = await client.rpc.sandbox.getHostSupport();
  return capabilities.some(({ name, supported }) => name === "network_filtering" && supported);
}

export function sandboxConfig(workspace: Workspace): SandboxConfig {
  const { directory, readable, opened, sites, hidden, closed } = workspace;
  // The SDK itself hides the home folder of the user. It can't open a path inside of a denied one.
  const deniedPaths = [...hidden.filter((folder) => folder !== homedir()), ...closed].flatMap((folder) => {
    return without([directory, ...readable].filter((open) => isInside(open, folder)), folder);
  });
  const installed = [...programFolders(), ...otherProgramFolders(), "/nix/store"];
  const places = [...openHome(workspace), ...opened, ...installed].filter((path) => existsSync(path));
  return {
    enabled: true,
    // Lets a command ask to leave the sandbox, which permissions.ts passes on to the user.
    allowBypass: true,
    addCurrentWorkingDirectory: false,
    // For a command that names a program, the SDK would open its settings and sign-ins, such as
    // `.npmrc`, and let it write to its caches and to all of `.cargo`, where other programs are.
    allowDevToolAccess: false,
    // They work outside of the copies, and ask for permission before each call.
    sandboxMcpServers: false,
    userPolicy: {
      filesystem: { readwritePaths: [directory], readonlyPaths: [...readable, ...places], deniedPaths },
      network: {
        ...(sites.length > 0 ? { allowOutbound: true, allowedHosts: sites } : { allowOutbound: false }),
        allowLocalNetwork: false,
      },
    },
    credentials: {
      envVars: Object.fromEntries(
        [...secretVariables(), OUTSIDE].map((name) => [name, { injectHosts: NOWHERE }]),
      ),
    },
  };
}

/** Commands get something else instead of the value, which the SDK would replace only there. */
const NOWHERE = ["nowhere.invalid"];

/** This variable of the SDK is "yes" only for commands outside of the sandbox. The others get something else. */
export const OUTSIDE = "TSUKIBITO_OUTSIDE_SANDBOX";

/** Writes what shells run before each command to `folder`, which commands can read, and returns the options. */
export function shellOptions(folder: string) {
  mkdirSync(folder, { recursive: true });
  // This sandbox has no network, so commands need the packages that are already in the home folder.
  const { GOMODCACHE, NUGET_PACKAGES, ...caches } = CACHES;
  const bash = { path: join(folder, "before-commands.sh"), shell: "bash" as const };
  writeFileSync(bash.path, beforeCommands(`[ "$${OUTSIDE}" != yes ]`, caches));
  const powershell = { path: join(folder, "before-commands.ps1"), shell: "powershell" as const };
  writeFileSync(powershell.path, beforeCommandsOfWindows(`$env:${OUTSIDE} -ne 'yes'`, caches));
  return { initScripts: [bash, powershell] };
}
