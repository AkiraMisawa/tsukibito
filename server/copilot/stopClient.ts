import type { ChildProcess } from "node:child_process";
import type { CopilotClient } from "@microsoft/copilot-sdk";

/**
 * Stops the client. Ctrl+C in a terminal ends the process of Copilot at the same time, and then the
 * SDK often waits 10 seconds for an answer that can't come any more.
 */
export async function stopClient(client: CopilotClient): Promise<void> {
  const { cliProcess } = client as unknown as { cliProcess: ChildProcess | null };
  cliProcess?.once("exit", () => void client.forceStop());
  await client.stop();
}
