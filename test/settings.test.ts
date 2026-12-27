import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { configPath } from "../server/config.ts";
import { Host } from "../server/host.ts";
import type { ModelOption, Models } from "../shared/chat.ts";
import { en } from "../shared/locales/en.ts";
import { ja } from "../shared/locales/ja.ts";
import type { Accounts, SettingsView } from "../shared/settings.ts";
import {
  app,
  azure,
  changeSetting,
  createChat,
  FIRST,
  get,
  home,
  host,
  ORIGIN,
  post,
  put,
  restartWith,
  watchUntil,
} from "./harness.ts";
import { PATIENCE_MS } from "./patience.ts";

const readText = () => readFileSync(configPath(home), "utf8");
const writeText = (text: string) => writeFileSync(configPath(home), text);
const view = () => get<SettingsView>("/api/settings");

test("changes one setting at once and keeps the rest of the file", { tags: ["CONF-7", "CONF-1"] }, async () => {
  await restartWith({ words: ["Yes"] });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "First", model: FIRST });
  await watchUntil(id, (s) => !s.running);

  const text = `{
  // Two deployments in one subscription
  "azure": {
    "baseUrl": "${azure.url}",
    "models": [{ "id": "gpt-4.1" }, { "id": "gpt-5", "deployment": "third" }],
  },
  "port": 5000 // Free on this computer
}
`;
  writeText(text);
  expect((await changeSetting("instructions", "Always rhyme.")).status).toBe(200);
  expect((await changeSetting("defaultModel", FIRST)).status).toBe(200);
  expect(readText()).toBe(`{
  "$schema": "./config.schema.json",
  // Two deployments in one subscription
  "azure": {
    "baseUrl": "${azure.url}",
    "models": [{ "id": "gpt-4.1" }, { "id": "gpt-5", "deployment": "third" }],
  },
  "port": 5000, // Free on this computer
  "instructions": "Always rhyme.",
  "defaultModel": "${FIRST}"
}
`);

  const { options } = await get<{ options: ModelOption[] }>("/api/models");
  expect(options.map((option) => option.id)).toEqual([FIRST, "azure/gpt-4.1"]);
  // An open conversation continues with the new settings.
  await post(`/api/chats/${id}/messages`, { text: "Second", model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.length === 4);
  expect(azure.requests.at(-1)!.body.model).toBe("third");
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("Always rhyme.");
});

test("a setting that gets its default again leaves nothing behind", { tags: ["CONF-19"] }, async () => {
  await changeSetting("copilot.host", "https://example.ghe.com");
  expect((await view()).values.copilot).toEqual({ host: "https://example.ghe.com" });
  expect((await changeSetting("copilot.host")).status).toBe(200);
  expect((await view()).values).not.toHaveProperty("copilot");
  expect(readText()).not.toContain("copilot");
});

test("answers what a page is loading while new settings replace the agent", { tags: ["CONF-7"] }, async () => {
  await createChat();
  const load = () => Promise.all(["/api/accounts", "/api/models", "/api/chats"].map(get));
  const expected = await load();
  for (const instructions of ["Be brief.", "Always rhyme.", "Be kind."]) {
    const loading = load();
    expect((await changeSetting("instructions", instructions)).status).toBe(200);
    expect(await loading).toEqual(expected);
  }
});

test("refuses settings that are not valid and changes nothing", { tags: ["CONF-2", "CONF-7"] }, async () => {
  const before = readText();
  const refused = async (response: Response, detail: RegExp) => {
    expect(response.status).toBe(400);
    const { error } = await response.json();
    expect(error).toMatchObject({ code: "config-invalid", detail: expect.stringMatching(detail) });
    expect(readText()).toBe(before);
  };
  await refused(await changeSetting("azure.baseUrl", "not a URL"), /config\.json:\d+ azure\.baseUrl: /);
  await refused(await changeSetting("prot", 1), /"prot"/);
  await refused(await saveFile('{\n  "port": 1,\n  "prot": 1\n}', before), /config\.json:3 .*"prot"/);
  await refused(await saveFile('{\n  "port": 1,\n  prot\n}', before), /config\.json:3 /);
});

const saveFile = (text: string, base: string) => put("/api/settings/file", { text, base });

test("changes made during a reply are used once it is done", { tags: ["CONF-8"] }, async () => {
  await restartWith({ words: Array(40).fill("a"), delayMs: 50 });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "A long story", model: FIRST });

  expect(await (await changeSetting("language", "ja")).json()).toMatchObject({
    values: { language: "ja" },
    waiting: false,
  });
  expect(await (await changeSetting("appearance.fontSize", 16)).json()).toMatchObject({ waiting: false });
  expect(await (await changeSetting("instructions", "Be brief.")).json()).toMatchObject({
    values: { instructions: "Be brief." },
    waiting: true,
  });
  expect((await watchUntil(id, () => true)).running).toBe(true);
  const { messages } = await watchUntil(id, (s) => !s.running);
  expect(messages.at(-1)).toMatchObject({ text: "a".repeat(40) });

  await vi.waitFor(async () => expect((await view()).waiting).toBe(false), PATIENCE_MS);
  await post(`/api/chats/${id}/messages`, { text: "Another one", model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.length === 4);
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("Be brief.");
});

test("uses what another editor saves, and the last settings while there is a mistake", { tags: ["CONF-20"] }, async () => {
  const models = async () => (await get<Models>("/api/models")).options.map(({ id }) => id);
  const settings = (rest: string) => `{\n  "azure": {\n    "baseUrl": "${azure.url}",\n    ${rest}\n  }\n}`;

  writeText(settings('"models": [{ "id": "gpt-5-mini" }]'));
  await vi.waitFor(async () => expect(await models()).toEqual(["azure/gpt-5-mini"]), PATIENCE_MS);

  writeText(settings('"modles": [{ "id": "o3" }]'));
  expect(await view()).toMatchObject({
    values: { azure: { models: [{ id: "gpt-5-mini" }] } },
    problem: { code: "config-invalid", detail: expect.stringMatching(/^config\.json:4 .*"modles"/) },
  });
  const shop = { command: "node", args: ["${env:NOT_SET}"] };
  writeText(JSON.stringify({ mcpServers: { shop } }));
  expect(await view()).toMatchObject({ problem: { code: "mcp-variable-missing", detail: "NOT_SET" } });
  expect((await changeSetting("mcpServers", { shop })).status).toBe(400);
  expect(await models()).toEqual(["azure/gpt-5-mini"]);

  writeText(settings('"models": [{ "id": "o3" }]'));
  expect(await view()).toMatchObject({ values: { azure: { models: [{ id: "o3" }] } }, problem: null });
  await vi.waitFor(async () => expect(await models()).toEqual(["azure/o3"]), PATIENCE_MS);
});

test("doesn't overwrite what another program has saved", { tags: ["CONF-22"] }, async () => {
  const read = async () => (await app.request(`${ORIGIN}/api/settings/file`)).text();
  const base = await read();
  const elsewhere = '{ "instructions": "From elsewhere" }';
  writeText(elsewhere);

  const refused = await saveFile('{ "instructions": "From the app" }', base);
  expect(refused.status).toBe(409);
  expect((await refused.json()).error).toMatchObject({ code: "config-changed" });
  expect(await read()).toBe(elsewhere);

  const saved = '// Mine\n{ "instructions": "From the app" }';
  expect(await (await saveFile(saved, elsewhere)).json()).toMatchObject({
    values: { instructions: "From the app" },
  });
  expect(readText()).toBe(saved);
});

test("explains the settings to editors in the user's language", { tags: ["CONF-21"] }, async () => {
  const schema = () => JSON.parse(readFileSync(join(home, "config.schema.json"), "utf8"));
  const titles = () => {
    const { language, azure } = schema().properties;
    return [language.title, azure.properties.baseUrl.title];
  };
  const { language, "azure.baseUrl": baseUrl } = en.settings.items;
  await changeSetting("language", "en");
  expect(titles()).toEqual([language.title, baseUrl.title]);
  expect(schema()).toMatchObject({ allowComments: true, allowTrailingCommas: true });
  await changeSetting("language", "ja");
  expect(titles()).toEqual([ja.settings.items.language.title, ja.settings.items["azure.baseUrl"].title]);

  // Without a file, there is one to edit after the first start.
  await host.stop();
  rmSync(configPath(home));
  await Host.start(home).then((host) => host.stop());
  expect(JSON.parse(readText())).toEqual({ $schema: "./config.schema.json" });
});

test("starts without the Azure key and says which variable to set", { tags: ["CONF-9"] }, async () => {
  vi.stubEnv("AZURE_OPENAI_API_KEY", undefined);
  await restartWith({ words: ["Yes"] });
  expect(await get("/api/models")).toEqual({
    options: [],
    problems: [{ code: "api-key-missing", detail: "AZURE_OPENAI_API_KEY" }],
  });
  const { azureKey } = await get<SettingsView>("/api/settings");
  expect(azureKey).toEqual({ variable: "AZURE_OPENAI_API_KEY", present: false });
});

test("signs in to GitHub in the browser and reports a refusal", { tags: ["CONF-10"] }, async () => {
  expect(await get("/api/accounts")).toEqual({ accounts: [], signInUrl: null, problem: null });

  const { signInUrl } = (await (await post("/api/accounts/sign-in", {})).json()) as Accounts;
  const url = new URL(signInUrl!);
  expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");

  // GitHub sends the browser back to this address when the user cancels.
  const { redirect_uri, state } = Object.fromEntries(url.searchParams);
  await fetch(`${redirect_uri}?${new URLSearchParams({ error: "access_denied", state: state! })}`);
  await vi.waitFor(async () => {
    const { signInUrl, problem } = await get<Accounts>("/api/accounts");
    expect(signInUrl).toBeNull();
    expect(problem?.detail).toContain("access_denied");
  });
});
