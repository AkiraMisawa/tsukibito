import type { CopilotClient } from "@microsoft/copilot-sdk";

/**
 * Lets Copilot find sign-ins in the keychain of the OS and keep new ones there. In the mode "empty",
 * which is also meant for servers with many users, the SDK forbids it and has no option for that.
 */
export function withKeychain(client: CopilotClient): CopilotClient {
  const inner = client as unknown as { buildRuntimeEnv: () => NodeJS.ProcessEnv };
  const build = inner.buildRuntimeEnv.bind(client);
  const { COPILOT_DISABLE_KEYTAR } = process.env;
  inner.buildRuntimeEnv = () => ({ ...build(), COPILOT_DISABLE_KEYTAR });
  return client;
}
