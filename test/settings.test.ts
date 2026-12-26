import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { configPath } from "../server/config.ts";
import type { ModelOption } from "../shared/chat.ts";
import type { Accounts, SettingsView } from "../shared/settings.ts";
import {
  azure,
  createChat,
  FIRST,
  get,
  home,
  post,
  put,
  restartWith,
  watchUntil,
} from "./harness.ts";

const readConfig = () => JSON.parse(readFileSync(configPath(home), "utf8"));

async function change(changed: object): Promise<Response> {
  const { settings } = await get<SettingsView>("/api/settings");
  return put("/api/settings", { ...settings, ...changed });
}

test("applies new settings at once and keeps the rest of the file", { tags: ["CONF-7", "CONF-1"] }, async () => {
  await restartWith({ words: ["Yes"] }, { port: 5000 });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "First", model: FIRST });
  await watchUntil(id, (s) => !s.running);

  const models = [{ id: "gpt-4.1" }, { id: "gpt-5", deployment: "third" }];
  const expertsDirectory = join(home, "elsewhere");
  const response = await change({
    language: "ja",
    instructions: "Always rhyme.",
    defaultModel: FIRST,
    expertsDirectory,
    azure: { baseUrl: azure.url, models },
  });
  expect(response.status).toBe(200);
  expect(readConfig()).toEqual({
    port: 5000,
    language: "ja",
    instructions: "Always rhyme.",
    defaultModel: FIRST,
    expertsDirectory,
    azure: { baseUrl: azure.url, models },
  });

  const { options } = await get<{ options: ModelOption[] }>("/api/models");
  expect(options.map((option) => option.id)).toEqual([FIRST, "azure/gpt-4.1"]);
  // An open conversation continues with the new settings.
  await post(`/api/chats/${id}/messages`, { text: "Second", model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.length === 4);
  expect(azure.requests.at(-1)!.body.model).toBe("third");
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("Always rhyme.");
});

test("answers what a page is loading while new settings replace the agent", { tags: ["CONF-7"] }, async () => {
  await createChat();
  const load = () => Promise.all(["/api/accounts", "/api/models", "/api/chats"].map(get));
  const expected = await load();
  for (const instructions of ["Be brief.", "Always rhyme.", "Be kind."]) {
    const loading = load();
    expect((await change({ instructions })).status).toBe(200);
    expect(await loading).toEqual(expected);
  }
});

test("refuses settings that are not valid and changes nothing", { tags: ["CONF-2", "CONF-7"] }, async () => {
  const before = readConfig();
  const response = await change({ azure: { baseUrl: "not a URL", models: [{ id: "gpt-5" }] } });
  expect(response.status).toBe(400);
  expect((await response.json()).error).toMatchObject({
    code: "config-invalid",
    detail: expect.stringContaining("baseUrl"),
  });
  expect(readConfig()).toEqual(before);
});

test("changes only the language while a reply is in progress", { tags: ["CONF-8"] }, async () => {
  await restartWith({ words: Array(200).fill("a"), delayMs: 50 });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "A long story", model: FIRST });

  expect((await change({ instructions: "Be brief." })).status).toBe(409);
  expect((await change({ language: "ja" })).status).toBe(200);
  expect((await watchUntil(id, () => true)).running).toBe(true);
  expect(readConfig()).toMatchObject({ language: "ja" });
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
