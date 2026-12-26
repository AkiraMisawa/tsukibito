import type { AccountInfo } from "@anthropic-ai/claude-agent-sdk";

export function isSignedIn({ email, tokenSource = "none", apiKeySource = "none" }: AccountInfo): boolean {
  return Boolean(email) || tokenSource !== "none" || apiKeySource !== "none";
}

/** Whether a Claude plan covers the use, instead of paying for each token */
export function hasPlan({ subscriptionType, apiKeySource = "none" }: AccountInfo): boolean {
  return Boolean(subscriptionType) && apiKeySource === "none";
}
