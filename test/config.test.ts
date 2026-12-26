import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import {
  copilotEnv,
  expertsDirectory,
  homeDirectory,
  loadConfig,
  parseConfig,
} from "../server/config.ts";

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
    expect(() => parseConfig('{"port": 1')).toThrow(/JSON/);
  });

  test("refuses an API key in the file", { tags: ["CONF-3"] }, () => {
    const azure = { baseUrl: "https://example.com", models: [{ id: "gpt-5" }], apiKey: "secret" };
    expect(() => parseConfig(JSON.stringify({ azure }))).toThrow(/apiKey/);
  });

  test("keeps everything in TSUKIBITO_HOME if set", { tags: ["CONF-5"] }, () => {
    const work = join(import.meta.dirname, "work");
    expect(homeDirectory({ TSUKIBITO_HOME: work })).toBe(work);
  });

  test("takes ~ for the folder of the user", { tags: ["CONF-5"] }, () => {
    const directory = (path: string) =>
      expertsDirectory(parseConfig(JSON.stringify({ expertsDirectory: path })), "home");
    expect(directory("~/experts")).toBe(join(homedir(), "experts"));
    expect(directory("experts")).toBe(resolve("home", "experts"));
  });

  test("does not pass GitHub tokens for other uses to Copilot", { tags: ["CONF-4"] }, () => {
    const env = { GH_TOKEN: "a", GITHUB_TOKEN: "b", COPILOT_GITHUB_TOKEN: "c", PATH: "d" };
    expect(copilotEnv(parseConfig("{}"), "home", env)).toEqual({
      COPILOT_GITHUB_TOKEN: "c",
      PATH: "d",
      COPILOT_HOME: join("home", "copilot"),
      COPILOT_GH_HOST: "https://github.com",
      GH_CONFIG_DIR: join("home", "copilot", "gh"),
    });
  });
});
