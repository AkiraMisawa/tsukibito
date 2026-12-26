import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { copilotEnv, homeDirectory, loadConfig, parseConfig } from "../server/config.ts";

describe("config", () => {
  test("uses the defaults without a file", () => {
    const config = loadConfig(join(import.meta.dirname, "no-such-folder"));
    expect(config).toEqual({
      port: 4321,
      instructions: "",
      mcpServers: {},
      prices: {},
      azure: { models: [], apiKeyEnv: "AZURE_OPENAI_API_KEY", wireApi: "responses" },
      claude: { enabled: false },
      copilot: { host: "https://github.com" },
    });
  });

  test("names a misspelled setting", { tags: ["CONF-2"] }, () => {
    expect(() => parseConfig('{"prot": 1}')).toThrow(/prot/);
  });

  test("refuses an API key in the file", { tags: ["CONF-3"] }, () => {
    const azure = { baseUrl: "https://example.com", models: [{ id: "gpt-5" }], apiKey: "secret" };
    expect(() => parseConfig(JSON.stringify({ azure }))).toThrow(/apiKey/);
  });

  test("keeps everything in TSUKIBITO_HOME if set", { tags: ["CONF-5"] }, () => {
    const work = join(import.meta.dirname, "work");
    expect(homeDirectory({ TSUKIBITO_HOME: work })).toBe(work);
  });

  test("does not pass GitHub tokens for other uses to Copilot", { tags: ["CONF-4"] }, () => {
    const env = { GH_TOKEN: "a", GITHUB_TOKEN: "b", COPILOT_GITHUB_TOKEN: "c", PATH: "d" };
    expect(copilotEnv(parseConfig("{}"), "home", env)).toEqual({
      COPILOT_GITHUB_TOKEN: "c",
      PATH: "d",
      COPILOT_HOME: join("home", "copilot"),
      COPILOT_GH_HOST: "https://github.com",
    });
  });
});
