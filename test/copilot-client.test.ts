import type { ChildProcess } from "node:child_process";
import { CopilotClient, RuntimeConnection } from "@microsoft/copilot-sdk";
import { expect, test } from "vitest";
import { stopClient } from "../server/copilot/stopClient.ts";
import { home } from "./harness.ts";

/** Starts a client and returns the process of Copilot too, which the SDK keeps for itself. */
async function startClient() {
  const runtime = RuntimeConnection.forSpawnedStdio({ baseDirectory: home, workingDirectory: home });
  const client = new CopilotClient({ mode: "empty", runtime });
  await client.start();
  const { cliProcess } = client as unknown as { cliProcess: ChildProcess };
  return { client, copilot: cliProcess };
}

test("ends at once if Copilot was told to end too", { tags: ["SCREEN-1"] }, async () => {
  // Without help, the SDK waits 10 seconds in about half of the cases.
  const clients = await Promise.all(Array.from({ length: 6 }, startClient));
  for (const { copilot } of clients) copilot.kill();
  const begun = performance.now();
  await Promise.all(clients.map(({ client }) => stopClient(client)));
  expect(performance.now() - begun).toBeLessThan(5_000);
});
