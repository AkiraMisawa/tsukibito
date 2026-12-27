import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { configPath } from "../server/config.ts";
import type { Expert, Models } from "../shared/chat.ts";
import { closestEffort } from "../shared/effort.ts";
import type { Triggers } from "../shared/triggers.ts";
import {
  azure,
  changeSetting,
  createChat,
  FIRST,
  FIRST_NAME,
  get,
  home,
  host,
  post,
  put,
  restartWith,
  SECOND,
  SECOND_NAME,
  settle,
  start,
  watchUntil,
  WITH_CLAUDE,
} from "./harness.ts";

const MANAGER = JSON.stringify(`You are "tsukibito"`).slice(1, -1);

const profilePath = () => join(home, "experts", "stock", "EXPERT.md");

function addExpert(profile: string) {
  mkdirSync(join(home, "experts", "stock"), { recursive: true });
  writeFileSync(profilePath(), profile);
}

/** The model and the effort of every request so far */
function sent(): (string | undefined)[][] {
  return azure.requests.map(({ body }) => {
    const { model, reasoning } = body as { model: string; reasoning?: { effort?: string } };
    return [model, reasoning?.effort];
  });
}

async function ask(id: string, model: string, effort?: string | null) {
  const before = (await watchUntil(id, () => true)).messages.length;
  await post(`/api/chats/${id}/messages`, { text: "Please", model, effort });
  return watchUntil(id, (s) => !s.running && s.messages.length === before + 2);
}

test("finds the closest level that a model offers", { tags: ["CONF-12"] }, () => {
  expect(closestEffort("high", ["low", "medium", "high"])).toBe("high");
  expect(closestEffort("max", ["low", "medium", "high"])).toBe("high");
  expect(closestEffort("none", ["low", "medium", "high"])).toBe("low");
  expect(closestEffort("high", [])).toBeNull();
  expect(closestEffort(null, ["low"])).toBeNull();
});

test("changes the effort from message to message, and never sends it to a model without it", { tags: ["CONF-11", "CONF-12"] }, async () => {
  const id = await createChat();
  expect(await ask(id, FIRST, "high")).toMatchObject({ model: FIRST, effort: "high" });
  // The SDK would go on with the last level here.
  expect(await ask(id, SECOND, null)).toMatchObject({ model: SECOND, effort: null });
  expect(await ask(id, FIRST)).toMatchObject({ model: FIRST, effort: null });
  await ask(id, FIRST, "low");
  expect(sent()).toEqual([
    [FIRST_NAME, "high"],
    // This one has no levels with Azure OpenAI, but all of them with Claude.
    [SECOND_NAME, WITH_CLAUDE ? "medium" : undefined],
    [FIRST_NAME, "medium"],
    [FIRST_NAME, "low"],
  ]);

  await restartWith({ words: ["Yes"] });
  expect(await watchUntil(id, () => true)).toMatchObject({ model: FIRST, effort: "low" });
});

test("uses the effort of the expert, which tsukibito can change for one request", { tags: ["CONF-11", "CONF-12"] }, async () => {
  addExpert("---\nname: Stock keeper\ndescription: Counts\neffort: max\n---\n");
  const request = { expert: "stock", title: "Count", message: "Count the apples" };
  await restartWith({
    words: ["Yes"],
    calls: [
      { by: MANAGER, name: "ask_expert", args: request },
      { by: MANAGER, name: "ask_expert", args: { ...request, effort: "low" } },
    ],
  });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Please", model: FIRST, effort: "medium" });
  await watchUntil(id, (s) => !s.running && s.messages.length === 4);
  await settle();
  // If the model has no "max", the first request gets the closest level.
  const highest = WITH_CLAUDE ? "max" : "high";
  const efforts = sent().map(([, effort]) => effort);
  expect(efforts.sort()).toEqual([highest, "low", "medium", "medium", "medium"].sort());
});

test("uses the general effort for automatic work, unless the work has its own", { tags: ["CONF-11"] }, async () => {
  addExpert("---\nname: Stock keeper\ndescription: Counts\n---\n");
  await host.stop();
  await start({ defaultEffort: "low" });
  const draft = {
    ...{ expert: "stock", title: "Count", message: "Count the apples", enabled: true },
    ...{ when: { kind: "schedule", time: "12:00", days: [] }, maxTokens: 200_000, maxRunsPerDay: 3 },
  };
  const run = async () => {
    const [trigger] = (await get<Triggers>("/api/triggers")).triggers;
    const before = azure.requests.length;
    await post(`/api/triggers/${trigger!.id}/run`, {});
    await expect.poll(async () => (await get<Triggers>("/api/triggers")).triggers[0]!.running).toBe(false);
    expect(azure.requests).toHaveLength(before + 1);
    return trigger!.id;
  };
  await post("/api/triggers", draft);
  const id = await run();
  expect((await put(`/api/triggers/${id}`, { ...draft, effort: "high" })).status).toBe(204);
  await run();
  expect(sent()).toEqual([
    [FIRST_NAME, "low"],
    [FIRST_NAME, "high"],
  ]);
});

test("the user's choice for an expert counts more than its profile, which stays as it is", { tags: ["CONF-13", "EXPERT-9"] }, async () => {
  const profile = `---\nname: Stock keeper\ndescription: Counts\nmodel: ${SECOND}\neffort: low\n---\n`;
  addExpert(profile);
  const change = (name: string, value?: string) =>
    changeSetting(["experts", "stock", name], value);
  const usual = async () => (await get<Expert[]>("/api/experts"))[0]!.usual;

  expect(await usual()).toEqual({ model: SECOND, effort: "low" });
  await change("model", FIRST);
  expect(await usual()).toEqual({ model: FIRST, effort: "low" });
  await change("effort", "high");
  expect(await get("/api/experts")).toMatchObject([
    {
      usual: { model: FIRST, effort: "high" },
      recommended: { model: SECOND, effort: "low" },
      chosen: { model: FIRST, effort: "high" },
    },
  ]);
  expect((await change("effort", "huge")).status).toBe(400);
  await change("model");
  await change("effort");
  expect(await usual()).toEqual({ model: SECOND, effort: "low" });
  expect(readFileSync(profilePath(), "utf8")).toBe(profile);
});

test.skipIf(WITH_CLAUDE)("offers the levels from the file, and keeps them when the settings are saved", { tags: ["CONF-7", "CONF-12"] }, async () => {
  const levels = async () => {
    const { options } = await get<Models>("/api/models");
    return options.map(({ id, efforts }) => [id, efforts]);
  };
  expect(await levels()).toEqual([
    [FIRST, ["low", "medium", "high"]],
    [SECOND, []],
  ]);

  const models = [{ id: "gpt-5", efforts: ["high", "xhigh"] }, { id: "o3-mini" }, { id: "gpt-5-chat" }];
  await host.stop();
  await start({ azure: { baseUrl: azure.url, models } });
  expect((await changeSetting("defaultEffort", "xhigh")).status).toBe(200);
  expect(JSON.parse(readFileSync(configPath(home), "utf8"))).toMatchObject({
    defaultEffort: "xhigh",
    azure: { models },
  });
  expect(await levels()).toEqual([
    [FIRST, ["high", "xhigh"]],
    ["azure/o3-mini", ["low", "medium", "high"]],
    ["azure/gpt-5-chat", []],
  ]);
});
