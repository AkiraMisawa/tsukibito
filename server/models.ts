import type { ModelInfo, NamedProviderConfig, ProviderModelConfig } from "@github/copilot-sdk";
import type { ModelOption } from "../shared/chat.ts";
import type { Config } from "./config.ts";

const AZURE = "azure";

type AzureModels = { providers?: NamedProviderConfig[]; models?: ProviderModelConfig[] };

/**
 * Azure OpenAIのモデルを、Copilotのモデルと並べて選べるようにSDKへ渡す設定。
 * SDKの中での名前は azure/モデル名 になり、会話の途中でも切り替えられる。
 */
export function azureModels(config: Config, env: NodeJS.ProcessEnv = process.env): AzureModels {
  const { azure } = config;
  if (!azure) return {};

  const apiKey = env[azure.apiKeyEnv];
  if (!apiKey) throw new Error(`環境変数 ${azure.apiKeyEnv} にAzure OpenAIのAPIキーを入れてください`);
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

export function azureOptions(config: Config): ModelOption[] {
  const models = config.azure?.models ?? [];
  return models.map(({ id }) => ({ id: `${AZURE}/${id}`, name: id, provider: "azure" }));
}

export function copilotOptions(models: ModelInfo[]): ModelOption[] {
  const usable = models.filter((model) => model.id !== "auto" && model.policy?.state !== "disabled");
  return [
    { id: "auto", name: "自動", provider: "copilot" },
    ...usable.map(({ id, name }): ModelOption => ({ id, name, provider: "copilot" })),
  ];
}

export function putFirst(options: ModelOption[], id: string | undefined): ModelOption[] {
  const first = options.find((option) => option.id === id);
  return first ? [first, ...options.filter((option) => option !== first)] : options;
}
