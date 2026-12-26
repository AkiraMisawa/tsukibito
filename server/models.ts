import type { ModelOption } from "../shared/chat.ts";

/** The ids of Azure OpenAI models are "azure/<model>". */
export const AZURE = "azure";

/** The id in our settings of an Azure OpenAI model, or null for a model of Copilot. */
export function azureModelId(id: string): string | null {
  return id.startsWith(`${AZURE}/`) ? id.slice(`${AZURE}/`.length) : null;
}

export function putFirst(options: ModelOption[], id: string | undefined): ModelOption[] {
  const first = options.find((option) => option.id === id);
  return first ? [first, ...options.filter((option) => option !== first)] : options;
}
