import type { ModelInfo } from "@github/copilot-sdk";
import { describe, expect, test } from "vitest";
import { parseConfig } from "../server/config.ts";
import { azureModels, copilotOptions, putFirst } from "../server/models.ts";

const config = parseConfig(
  JSON.stringify({
    azure: { baseUrl: "https://example.com", models: [{ id: "gpt-5", deployment: "my-gpt5" }] },
  }),
);

function copilotModel(id: string, state: "enabled" | "disabled" = "enabled"): ModelInfo {
  const limits = { max_context_window_tokens: 1 };
  const supports = { vision: false, reasoningEffort: false };
  return { id, name: id, capabilities: { supports, limits }, policy: { state, terms: "" } };
}

describe("モデルの選択肢", () => {
  test("Azureのキーがなければ、環境変数の名前を示して断る", () => {
    expect(() => azureModels(config, {})).toThrow(/AZURE_OPENAI_API_KEY/);
  });

  test("Azureへはデプロイ名で送る", () => {
    const { models } = azureModels(config, { AZURE_OPENAI_API_KEY: "key" });
    expect(models).toEqual([{ provider: "azure", id: "gpt-5", wireModel: "my-gpt5" }]);
  });

  test("Copilotは自動を先頭に、会社が止めているモデルを除いて並べる", () => {
    const models = [copilotModel("a"), copilotModel("auto"), copilotModel("b", "disabled")];
    expect(copilotOptions(models).map(({ id }) => id)).toEqual(["auto", "a"]);
  });

  test("既定のモデルが見つからなければ、並びを変えない", () => {
    const options = copilotOptions([copilotModel("a")]);
    expect(putFirst(options, "a").map(({ id }) => id)).toEqual(["a", "auto"]);
    expect(putFirst(options, "unknown")).toEqual(options);
  });
});
