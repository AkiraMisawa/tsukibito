import type { Config } from "./config.ts";
import { UserError } from "./errors.ts";

/** Has Azure OpenAI turn a recording into text. The hints are words that may be in it. */
export async function transcribeWithAzure(
  config: Config,
  recording: Uint8Array<ArrayBuffer>,
  hints: string[],
  language?: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  const { baseUrl, apiKeyEnv, apiVersion } = config.azure;
  const deployment = config.voice.azureDeployment;
  const key = env[apiKeyEnv];
  if (!baseUrl) throw new UserError("azure-endpoint-missing");
  if (!key) throw new UserError("api-key-missing", apiKeyEnv);
  const path = apiVersion ? `deployments/${encodeURIComponent(deployment)}` : "v1";
  const address = new URL(`/openai/${path}/audio/transcriptions`, baseUrl);
  if (apiVersion) address.searchParams.set("api-version", apiVersion);

  const form = new FormData();
  form.set("model", deployment);
  form.set("file", new Blob([recording], { type: "audio/wav" }), "recording.wav");
  for (const hint of hints) form.append("keywords[]", hint);
  // English words are part of every language here.
  for (const each of language ? new Set([language, "en"]) : []) form.append("languages[]", each);
  const response = await fetch(address, { method: "POST", headers: { "api-key": key }, body: form }).catch(
    (error: Error) => {
      throw new UserError("speech-failed", (error.cause as Error | undefined)?.message ?? error.message);
    },
  );
  const answer = await response.json().catch(() => null);
  if (!response.ok || typeof answer?.text !== "string") {
    throw new UserError("speech-failed", answer?.error?.message ?? `HTTP ${response.status}`);
  }
  return answer.text.trim();
}
