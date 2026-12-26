import type { ModelInfo, NamedProviderConfig, ProviderModelConfig } from "@github/copilot-sdk";
import type { ModelOption } from "../shared/chat.ts";
import type { Config } from "./config.ts";
import { UserError } from "./errors.ts";

const AZURE = "azure";

type AzureModels = { providers?: NamedProviderConfig[]; models?: ProviderModelConfig[] };

/**
 * Lets the SDK offer Azure OpenAI models next to those of Copilot. Their ids become
 * "azure/<model>", and a conversation can switch between the two at any time.
 */
export function azureModels(config: Config, env: NodeJS.ProcessEnv = process.env): AzureModels {
  const { azure } = config;
  if (!azure) return {};

  const apiKey = env[azure.apiKeyEnv];
  if (!apiKey) return {};
  return {
    providers: [
      {
        name: AZURE,
        type: "azure",
        baseUrl: azure.baseUrl,
        apiKey,
        wireApi: azure.wireApi,
        ...(azure.apiVersion && { azure: { apiVersion: azure.apiVersion } }),
      },
    ],
    models: azure.models.map(({ id, deployment }) => ({
      provider: AZURE,
      id,
      wireModel: deployment ?? id,
    })),
  };
}

/** The id in our settings of an Azure OpenAI model, or null for a model of Copilot. */
export function azureModelId(id: string): string | null {
  return id.startsWith(`${AZURE}/`) ? id.slice(`${AZURE}/`.length) : null;
}

/** Throws the reason if the models are configured but can't be used. */
export function azureOptions(config: Config, env: NodeJS.ProcessEnv = process.env): ModelOption[] {
  const { azure } = config;
  if (!azure) return [];
  if (!env[azure.apiKeyEnv]) throw new UserError("api-key-missing", azure.apiKeyEnv);
  return azure.models.map(({ id }) => ({ id: `${AZURE}/${id}`, name: id, provider: "azure" }));
}

export function copilotOptions(models: ModelInfo[]): ModelOption[] {
  const usable = models.filter((model) => model.id !== "auto" && model.policy?.state !== "disabled");
  return [
    { id: "auto", name: "Auto", provider: "copilot" },
    ...usable.map(({ id, name }): ModelOption => ({ id, name, provider: "copilot" })),
  ];
}

export function putFirst(options: ModelOption[], id: string | undefined): ModelOption[] {
  const first = options.find((option) => option.id === id);
  return first ? [first, ...options.filter((option) => option !== first)] : options;
}
