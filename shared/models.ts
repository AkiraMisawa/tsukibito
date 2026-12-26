import type { ModelOption, Provider } from "./chat.ts";

/** The ids of Azure OpenAI models are "azure/<model>". */
export const AZURE = "azure";
/** Those of Claude, when it doesn't come through Copilot, are "claude/<model>". */
export const CLAUDE = "claude";

/** The id in our settings of an Azure OpenAI model, or null for a model of Copilot. */
export function azureModelId(id: string): string | null {
  return id.startsWith(`${AZURE}/`) ? id.slice(`${AZURE}/`.length) : null;
}

/** The name for the Claude Agent SDK, or null for a model that another engine runs. */
export function claudeModelId(id: string): string | null {
  return id.startsWith(`${CLAUDE}/`) ? id.slice(`${CLAUDE}/`.length) : null;
}

export function providerOf(id: string): Provider {
  if (azureModelId(id) !== null) return "azure";
  return claudeModelId(id) !== null ? "claude" : "copilot";
}

/** Whether a conversation can change between two models. Claude keeps the history in its own form. */
export function canSwitch(from: string, to: string): boolean {
  return (providerOf(from) === "claude") === (providerOf(to) === "claude");
}

export function putFirst(options: ModelOption[], id: string | undefined): ModelOption[] {
  const first = options.find((option) => option.id === id);
  return first ? [first, ...options.filter((option) => option !== first)] : options;
}
