import type { ModelInfo } from "@github/copilot-sdk";
import { describe, expect, test } from "vitest";
import { parseConfig } from "../server/config.ts";
import { azureModels, azureOptions, copilotOptions } from "../server/copilot/models.ts";
import { putFirst } from "../shared/models.ts";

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

describe("model options", () => {
  test("leaves out Azure without a key and names the variable to set", { tags: ["CONF-9"] }, () => {
    expect(azureModels(config, {})).toEqual({});
    expect(() => azureOptions(config, {})).toThrow(/AZURE_OPENAI_API_KEY/);
  });

  test("sends the deployment name to Azure", { tags: ["CONF-1"] }, () => {
    const { models } = azureModels(config, { AZURE_OPENAI_API_KEY: "key" });
    expect(models).toEqual([{ provider: "azure", id: "gpt-5", wireModel: "my-gpt5" }]);
  });

  test("lists auto first and leaves out models that the company has disabled", { tags: ["CONF-1"] }, () => {
    const models = [copilotModel("a"), copilotModel("auto"), copilotModel("b", "disabled")];
    expect(copilotOptions(models).map(({ id }) => id)).toEqual(["auto", "a"]);
  });

  test("keeps the order when the default model is not found", { tags: ["CONF-1"] }, () => {
    const options = copilotOptions([copilotModel("a")]);
    expect(putFirst(options, "a").map(({ id }) => id)).toEqual(["a", "auto"]);
    expect(putFirst(options, "unknown")).toEqual(options);
  });
});
