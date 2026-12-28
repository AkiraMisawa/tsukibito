import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { Allowed } from "../shared/permissions.ts";
import { card, open, page, person, reply, send, tab, talkTo } from "./browser.ts";
import { ALLOWED } from "./fake-azure.ts";
import { addExpert } from "./folders.ts";
import { get, home, host, post, restartWith, start } from "./harness.ts";

const permissions = () => page.getByRole("region", { name: "Permissions", exact: true });
const entry = (text: string) => permissions().getByRole("listitem").filter({ hasText: text });
const button = (name: string) => page.getByRole("button", { name, exact: true });
const targets = async () => (await get<Allowed[]>("/api/permissions")).map(({ target }) => target);
const shop = (env: Record<string, string>) => ({
  command: process.execPath,
  args: [join(import.meta.dirname, "fake-mcp.mjs")],
  env,
});
const readsPage = (by: string) => ({ by, name: "web_fetch", args: { url: "https://wiki.invalid/a" } });

test("a question says what always would mean, and is not asked again", { tags: ["SAFE-16"] }, async () => {
  await restartWith({ words: ["ok"], calls: [readsPage("First"), readsPage("Second")] });
  await open();
  await send("First");
  await card().getByText('"Always" holds for all of wiki.invalid and for every expert and project').waitFor();
  await card().getByRole("button", { name: "Always allow" }).click();
  await reply().waitFor();
  await talkTo("tsukibito");
  await send("Second");
  await reply().waitFor();
  expect(await card().count()).toBe(0);
});

test("a tool that may change something can't be allowed for good", { tags: ["SAFE-16"] }, async () => {
  const calls = [{ name: "shop-stock", args: { item: "pears" } }];
  await restartWith({ words: ["ok"], calls }, { mcpServers: { shop: shop({}) } });
  await open();
  await send("How many?");
  await card().getByText("shop doesn't say that this tool only reads, so it can't be allowed for good.").waitFor();
  expect(await card().getByRole("button").allTextContents()).toEqual(["Allow once", "Allow stock in this conversation", "Deny"]);
});

test("the settings list what is allowed for good", { tags: ["SAFE-17"] }, async () => {
  await post("/api/permissions", [
    { kind: "site", target: "wiki.invalid" },
    { kind: "tools", target: "shop" },
  ]);
  // One was last used long ago.
  await host.stop();
  const path = join(home, "permissions.json");
  const saved = JSON.parse(readFileSync(path, "utf8"));
  Object.assign(saved.always[1], { uses: 4, last: new Date(Date.now() - 100 * 24 * 60 * 60 * 1000).toISOString() });
  writeFileSync(path, JSON.stringify(saved));
  await start();

  await open();
  await page.getByRole("link", { name: "Settings" }).click();
  await button("Permissions").click();
  await entry("wiki.invalid").getByText("Not used yet").waitFor();
  await entry("Tools of shop that only read").getByText(/^Used 4 times, last /).waitFor();
  expect(await permissions().getByText("Do you still need it?").count()).toBe(1);

  await button("Take back wiki.invalid").click();
  await entry("wiki.invalid").getByText("Taken back", { exact: true }).waitFor();
  expect(await targets()).toEqual(["shop"]);
  await button("Allow wiki.invalid again").click();
  await entry("wiki.invalid").getByText("Not used yet").waitFor();
  expect(await targets()).toEqual(["shop", "wiki.invalid"]);

  const ahead = permissions().getByRole("textbox", { name: "Allow a site ahead" });
  await ahead.fill("*.invalid");
  await ahead.press("Enter");
  await permissions().getByRole("alert").getByText('"*.invalid" is no site.').waitFor();
  await ahead.fill("*.corp.invalid");
  await permissions().getByRole("button", { name: "Allow", exact: true }).click();
  await entry("*.corp.invalid").waitFor();
  expect(await ahead.inputValue()).toBe("");
  expect(await permissions().getByRole("alert").count()).toBe(0);

  await page.getByRole("searchbox").fill("allow a site");
  await expect.poll(() => page.locator("[data-group]").count()).toBe(1);
  await permissions().waitFor();
});

test("the page of an expert allows what it names at once", { tags: ["SAFE-18"] }, async () => {
  addExpert("stock", "Stock keeper", "sites: [wiki.invalid, news.invalid, a.corp.invalid]\nmcpServers: [shop]\n");
  addExpert("broken", "Broken", "sites: [https://wiki.invalid/a]\n");
  const uses = page.getByRole("region", { name: "What it uses" });
  await restartWith({ words: ["ok"], calls: [{ ...readsPage("Count") }] }, { mcpServers: { shop: shop({}) } });
  await post("/api/permissions", [{ kind: "site", target: "*.corp.invalid" }]);
  await open();

  // Naming it allows nothing.
  await talkTo("Stock keeper");
  await send("Count");
  await card().getByRole("button", { name: "Deny" }).click();
  await reply().waitFor();
  await person("Stock keeper").click();
  await tab("Settings").click();
  await expect.poll(() => uses.getByRole("listitem").allTextContents()).toEqual([
    "wiki.invalid",
    "news.invalid",
    "a.corp.invalidAllowed",
    "Tools of shop that only read",
  ]);
  await uses.getByRole("checkbox", { name: "news.invalid" }).uncheck();
  await uses.getByRole("button", { name: "Allow the chosen 2" }).click();
  await expect.poll(() => uses.getByText("Allowed", { exact: true }).count()).toBe(3);
  expect(await targets()).toEqual(["*.corp.invalid", "wiki.invalid", "shop"]);
  expect(await uses.getByRole("button").isDisabled()).toBe(true);
  await uses.getByRole("checkbox", { name: "news.invalid" }).check();
  await uses.getByRole("button", { name: "Allow the chosen one" }).click();
  await expect.poll(() => uses.getByRole("button").count()).toBe(0);
  await uses.getByRole("link").first().click();
  await expect.poll(async () => (await permissions().boundingBox())!.y).toBeLessThan(300);

  await person("Broken").click();
  await tab("Settings").click();
  await page.getByText("Use a site such as wiki.example.com or *.example.com").first().waitFor();
});

test("the mode and the model of the judge are chosen on the page", { tags: ["SAFE-19", "SAFE-22"] }, async () => {
  await host.stop();
  await start({ permissions: undefined });
  await open();
  await page.getByRole("link", { name: "Settings" }).click();
  const mode = (name: RegExp) => permissions().getByRole("radio", { name });
  expect(await mode(/^Automatic/).isChecked()).toBe(true);
  await mode(/^Only what I allow/).click();
  await expect.poll(() => host.values.permissions).toEqual({ mode: "allowlist" });
  // The page shows a change once it is saved.
  await expect.poll(() => mode(/^Only what I allow/).isChecked()).toBe(true);
  const model = permissions().getByRole("combobox", { name: "Model of the judge" });
  expect(await model.textContent()).toContain("Claude Haiku, or else the one of the conversation");
  await model.selectOption("azure/gpt-4.1");
  await expect.poll(() => host.values.permissions).toEqual({ mode: "allowlist", model: "azure/gpt-4.1" });
});

test("the user sees why the judge asks, and what it let pass", { tags: ["SAFE-19", "SAFE-21"] }, async () => {
  const doubt = JSON.stringify({ allow: false, reason: "The address has figures of yours in it." });
  const answers = [doubt, "no idea", ...Array(6).fill(ALLOWED)];
  const calls = [
    { by: "First", name: "web_fetch", args: { url: "https://charts.invalid/draw?loss=120" } },
    { by: "Second", name: "web_fetch", args: { url: "https://news.invalid/" } },
    ...[1, 2, 3, 4, 5].map((page) => ({ by: "Third", name: "web_fetch", args: { url: `https://wiki.invalid/${page}` } })),
    { by: "Third", name: "shop-other0", args: { item: "pears" } },
  ];
  const settings = { permissions: { mode: "auto" }, mcpServers: { shop: shop({ OTHERS: "1" }) } };
  await restartWith({ words: ["ok"], calls, judge: () => answers.shift()! }, settings);
  await open();
  await send("First");
  await card().getByText("The judge leaves this to you: The address has figures of yours in it.").waitFor();
  await card().getByRole("button", { name: "Deny" }).click();
  await reply().waitFor();
  await talkTo("tsukibito");
  await send("Second");
  await card().getByText("The judge gave no answer, so this is up to you.").waitFor();
  await card().getByRole("button", { name: "Deny" }).click();
  await reply().waitFor();
  await talkTo("tsukibito");
  await send("Third");
  await reply().waitFor();
  expect(await card().count()).toBe(0);

  await page.getByRole("link", { name: "Judge: 6 passed" }).click();
  await expect.poll(async () => (await permissions().boundingBox())!.y).toBeLessThan(300);
  const wiki = permissions().getByRole("listitem").filter({ hasText: "https://wiki.invalid/" });
  await entry("shop / other0").getByText('"item": "pears"').waitFor();
  await entry("shop / other0").getByText("You have asked for it").waitFor();
  expect(await wiki.count()).toBe(4);
  await button("Show all 6").click();
  expect(await wiki.count()).toBe(5);
  // What may change something can't be allowed for good.
  expect(await entry("shop / other0").getByRole("button").count()).toBe(0);
  await wiki.first().getByRole("button", { name: "Always allow wiki.invalid" }).click();
  await expect.poll(targets).toEqual(["wiki.invalid"]);
  await expect.poll(() => button("Always allow wiki.invalid").count()).toBe(0);
  await wiki.first().getByRole("link", { name: "Third" }).click();
  await page.getByRole("link", { name: "Judge: 6 passed" }).waitFor();
});
