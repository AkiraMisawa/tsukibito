import type { Model, NamedProviderConfig, ProviderModelConfig } from "@microsoft/copilot-sdk";
import type { ModelOption } from "../../shared/chat.ts";
import { efforts, type Effort } from "../../shared/effort.ts";
import { AZURE } from "../../shared/models.ts";
import type { Config } from "../config.ts";
import { UserError } from "../errors.ts";

/** Azure OpenAI doesn't tell which models can be given an effort, nor which levels they take. */
const REASONING_MODEL = /^(o1(?!-mini|-preview)|o[3-9]|gpt-[5-9](?!.*chat))/;
const USUAL_EFFORTS: Effort[] = ["low", "medium", "high"];
/** The SDK leaves the pictures of tools out for a model of Azure OpenAI, unless it hears that the model sees them. */
const SEES_PICTURES = /^(gpt-4o|gpt-4\.1|gpt-[5-9]|o1(?!-mini|-preview)|o3(?!-mini)|o[4-9])/;

type AzureModels = { providers?: NamedProviderConfig[]; models?: ProviderModelConfig[] };

/**
 * Lets the SDK offer Azure OpenAI models next to those of Copilot. Their ids become
 * "azure/<model>", and a conversation can switch between the two at any time.
 */
export function azureModels(config: Config, env: NodeJS.ProcessEnv = process.env): AzureModels {
  const { baseUrl, models, apiKeyEnv, wireApi, apiVersion } = config.azure;
  const apiKey = env[apiKeyEnv];
  if (!baseUrl || models.length === 0 || !apiKey) return {};
  return {
    providers: [
      {
        name: AZURE,
        type: "azure",
        baseUrl,
        apiKey,
        wireApi,
        ...(apiVersion && { azure: { apiVersion } }),
      },
    ],
    models: models.map(({ id, deployment }) => ({
      provider: AZURE,
      id,
      wireModel: deployment ?? id,
      ...(SEES_PICTURES.test(id) && { capabilities: { supports: { vision: true } } }),
    })),
  };
}

/** Throws the reason if the models are configured but can't be used. */
export function azureOptions(config: Config, env: NodeJS.ProcessEnv = process.env): ModelOption[] {
  const { baseUrl, models, apiKeyEnv } = config.azure;
  if (!baseUrl && models.length === 0) return [];
  if (!baseUrl || models.length === 0) throw new UserError("azure-incomplete");
  if (!env[apiKeyEnv]) throw new UserError("api-key-missing", apiKeyEnv);
  return models.map(({ id, efforts }) => ({
    id: `${AZURE}/${id}`,
    name: id,
    provider: "azure",
    efforts: efforts ?? (REASONING_MODEL.test(id) ? USUAL_EFFORTS : []),
  }));
}

export function copilotOptions(models: Model[]): ModelOption[] {
  const usable = models.filter((model) => model.id !== "auto" && model.policy?.state !== "disabled");
  return [
    { id: "auto", name: "Auto", provider: "copilot", efforts: [] },
    ...usable.map(({ id, name, supportedReasoningEfforts: offered = [] }): ModelOption => ({
      id,
      name,
      provider: "copilot",
      efforts: efforts.filter((effort) => offered.includes(effort)),
    })),
  ];
}
