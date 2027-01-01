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
import { changeSetting } from "../server/configFile.ts";

describe("config", () => {
  test("uses the defaults without a file", { tags: ["CONF-18"] }, () => {
    const config = loadConfig(join(import.meta.dirname, "no-such-folder"));
    expect(config).toEqual({
      port: 4321,
      startAtLogin: true,
      keepAwake: true,
      appearance: { fontSize: 14, replyUsage: false },
      voice: { azureDeployment: "gpt-transcribe" },
      instructions: "",
      parallelRequests: 3,
      experts: {},
      workday: {
        start: "09:00",
        end: "18:00",
        breakStart: "12:00",
        breakEnd: "13:00",
        days: [1, 2, 3, 4, 5],
        buffer: 90,
      },
      brief: { notify: true, time: "08:30", parts: ["decisions", "week", "time", "ended", "today"] },
      diagramsForWork: { notes: true, tech: true, charts: false, colours: "none", direction: "fit", size: "medium" },
      diagramsToShow: { notes: true, tech: false, charts: true, colours: "main", direction: "fit", size: "medium" },
      diagramWishes: "",
      taskTokensPerDay: 300_000,
      templates: {},
      reviewTokensPerDay: 500_000,
      commentTokensPerDay: 2_000_000,
      permissions: { mode: "auto" },
      sandbox: { homeFolder: "programs", open: [], closed: [] },
      shortcuts: { list: "Mod+B", pane: "Mod+.", changes: "Mod+D" },
      sharing: { autoUpdate: true },
      mcpServers: {},
      prices: {},
      azure: { models: [], apiKeyEnv: "AZURE_OPENAI_API_KEY", wireApi: "responses" },
      claude: { enabled: false },
      copilot: { host: "https://github.com" },
    });
  });

  test("names a misspelled setting", { tags: ["CONF-2"] }, () => {
    expect(() => parseConfig('{"prot": 1}')).toThrow(/prot/);
    expect(() => parseConfig('{"port": 1')).toThrow(/config\.json:1 close brace/);
  });

  test("refuses an API key in the file", { tags: ["CONF-3"] }, () => {
    const azure = { baseUrl: "https://example.com", models: [{ id: "gpt-5" }], apiKey: "secret" };
    expect(() => parseConfig(JSON.stringify({ azure }))).toThrow(/apiKey/);
  });

  test("refuses shortcuts that can't work", { tags: ["SCREEN-26"] }, () => {
    const read = (shortcuts: object) => () => parseConfig(JSON.stringify({ shortcuts }));
    expect(read({ list: "Mod+Shift+P", pane: "mod+b" })()).toMatchObject({ shortcuts: { pane: "mod+b" } });
    expect(read({ list: "", pane: "", changes: "" })).not.toThrow();
    expect(read({ list: "Alt+B" })).toThrow(/Mod\+Shift\+B/);
    expect(read({ pane: "Mod+C" })).toThrow(/something else/);
    expect(read({ pane: "mod+b" })).toThrow(/same keys/);
    expect(read({ list: "mod+d" })).toThrow(/same keys/);
  });

  test("keeps comments with the setting before them", { tags: ["CONF-7"] }, () => {
    const change = (text: string, path: string[], value: unknown) =>
      changeSetting(text, path, value).split("\r\n").join("\n");
    const schema = '"$schema": "./config.schema.json"';
    const azure = `{ ${schema}, "azure": { "models": [] /* None yet */ } } // The end`;
    expect(change(azure, ["azure", "wireApi"], "completions")).toBe(`{
  ${schema},
  "azure": {
    "models": [], /* None yet */
    "wireApi": "completions"
  }
} // The end`);
    const port = `{\r\n  ${schema},\r\n  "port": 5000, // Free\r\n}`;
    expect(change(port, ["azure", "wireApi"], "completions")).toBe(
      `{\n  ${schema},\n  "port": 5000, // Free\n  "azure": {\n    "wireApi": "completions"\n  },\n}`,
    );
    expect(change(port, ["port"], 3)).toBe(`{\n  ${schema},\n  "port": 3, // Free\n}`);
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
    });
  });
});
