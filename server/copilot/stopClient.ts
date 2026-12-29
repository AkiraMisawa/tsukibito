import type { ChildProcess } from "node:child_process";
import type { CopilotClient } from "@microsoft/copilot-sdk";

/**
 * Stops the client. Ctrl+C in a terminal ends the process of Copilot at the same time, and then the
 * SDK often waits 10 seconds for an answer that can't come any more.
 */
export async function stopClient(client: CopilotClient): Promise<void> {
  // The SDK would start Copilot again for whoever still asks it something, such as an open page, and
  // nobody would stop that process. It uses this method for it, too.
  client.start = () => Promise.reject(new Error("Copilot has been stopped"));
  const { cliProcess } = client as unknown as { cliProcess: ChildProcess | null };
  cliProcess?.once("exit", () => void client.forceStop());
  await client.stop();
}
