import type { Model } from "@microsoft/copilot-sdk";
import { describe, expect, test } from "vitest";
import { parseConfig } from "../server/config.ts";
import { azureModels, azureOptions, copilotOptions } from "../server/copilot/models.ts";
import { putFirst } from "../shared/models.ts";

const config = parseConfig(
  JSON.stringify({
    azure: { baseUrl: "https://example.com", models: [{ id: "gpt-5", deployment: "my-gpt5" }] },
  }),
);

function copilotModel(id: string, state: "enabled" | "disabled" = "enabled"): Model {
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
    expect(models).toMatchObject([{ provider: "azure", id: "gpt-5", wireModel: "my-gpt5" }]);
  });

  test("knows which models of Azure see a picture that a tool returns", { tags: ["WEB-5"] }, () => {
    const seeing = ["gpt-5", "gpt-5.1-codex", "gpt-4.1-mini", "gpt-4o", "o3", "o4-mini"];
    const others = ["gpt-4", "gpt-35-turbo", "o1-mini", "o3-mini", "deepseek-r1"];
    const models = [...seeing, ...others].map((id) => ({ id }));
    const settings = parseConfig(JSON.stringify({ azure: { baseUrl: "https://example.com", models } }));
    const offered = azureModels(settings, { AZURE_OPENAI_API_KEY: "key" }).models!;
    expect(offered.filter(({ capabilities }) => capabilities?.supports?.vision).map(({ id }) => id)).toEqual(seeing);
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
