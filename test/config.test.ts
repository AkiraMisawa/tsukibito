import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { copilotEnv, homeDirectory, loadConfig, parseConfig } from "../server/config.ts";

describe("設定", () => {
  test("ファイルがなければ既定の値になる", () => {
    const config = loadConfig(join(import.meta.dirname, "no-such-folder"));
    expect(config).toEqual({
      port: 4321,
      instructions: "",
      mcpServers: {},
      copilot: { host: "https://github.com" },
    });
  });

  test("書き間違えた項目は、名前を示して断る", () => {
    expect(() => parseConfig('{"prot": 1}')).toThrow(/prot/);
  });

  test("APIキーを設定ファイルに書くと断る", () => {
    const azure = { baseUrl: "https://example.com", models: [{ id: "gpt-5" }], apiKey: "secret" };
    expect(() => parseConfig(JSON.stringify({ azure }))).toThrow(/apiKey/);
  });

  test("TSUKIBITO_HOMEで保存先を変えられる", () => {
    const work = join(import.meta.dirname, "work");
    expect(homeDirectory({ TSUKIBITO_HOME: work })).toBe(work);
  });

  test("別の用途のGitHubトークンは、Copilotに渡さない", () => {
    const env = { GH_TOKEN: "a", GITHUB_TOKEN: "b", COPILOT_GITHUB_TOKEN: "c", PATH: "d" };
    expect(copilotEnv(parseConfig("{}"), "home", env)).toEqual({
      COPILOT_GITHUB_TOKEN: "c",
      PATH: "d",
      COPILOT_HOME: join("home", "copilot"),
      COPILOT_GH_HOST: "https://github.com",
    });
  });
});
