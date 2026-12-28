import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { Allowed, ShownJudged } from "../shared/permissions.ts";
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
    { kind: "repository", target: "git.invalid/acme/pricer" },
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
  await entry("Pull requests to git.invalid/acme/pricer").waitFor();
  await button("Take back git.invalid/acme/pricer").click();
  await entry("git.invalid/acme/pricer").getByText("Taken back", { exact: true }).waitFor();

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

test("what commands can read is chosen on the page", { tags: ["DEV-21"] }, async () => {
  await open();
  await page.getByRole("link", { name: "Settings" }).click();
  const field = (name: string) => permissions().getByRole("region", { name }).getByRole("textbox");
  const reads = (name: string) => permissions().getByRole("radio", { name: new RegExp(`^${name}`) });
  expect(await reads("Only programs").isChecked()).toBe(true);
  await reads("Everything but keys and sign-ins").click();
  await expect.poll(() => host.values.sandbox).toEqual({ homeFolder: "all" });
  await field("Always open").fill("~/data\n\n  /mnt/results \n");
  await field("Always closed").fill("private");
  await field("Always closed").blur();
  await permissions().getByRole("alert").getByText("Write the whole path, such as ~/data").waitFor();
  await expect.poll(() => host.values.sandbox).toEqual({ homeFolder: "all", open: ["~/data", "/mnt/results"] });
  await field("Always closed").fill("~/private");
  await field("Always closed").blur();
  await expect.poll(() => host.values.sandbox).toMatchObject({ closed: ["~/private"] });
  // An empty field is the same as none.
  await field("Always open").fill("");
  await field("Always open").blur();
  await expect.poll(() => host.values.sandbox).toEqual({ homeFolder: "all", closed: ["~/private"] });
});

test("the user sees why the judge asks, and what it let pass", { tags: ["SAFE-19", "SAFE-21", "SAFE-24"] }, async () => {
  const doubt = JSON.stringify({ allow: false, reason: "The address has figures of yours in it." });
  const answers = [doubt, doubt, doubt, "no idea", ...Array(6).fill(ALLOWED)];
  const calls = [
    ...[1, 2, 3].map((loss) => ({ by: "First", name: "web_fetch", args: { url: `https://charts.invalid/draw?loss=${loss}` } })),
    { by: "Second", name: "web_fetch", args: { url: "https://news.invalid/" } },
    ...[1, 2, 3, 4, 5].map((page) => ({ by: "Third", name: "web_fetch", args: { url: `https://wiki.invalid/${page}` } })),
    { by: "Third", name: "shop-other0", args: { item: "pears" } },
  ];
  const settings = { permissions: { mode: "auto" }, mcpServers: { shop: shop({ OTHERS: "1" }) } };
  await restartWith({ words: ["ok"], calls, judge: () => answers.shift()! }, settings);
  await open();
  await send("First");
  // It has stopped two of them before.
  await card().getByText("The judge leaves this to you: The address has figures of yours in it.").waitFor();
  await card().getByRole("button", { name: "Deny" }).click();
  await reply().waitFor();
  await page.getByRole("link", { name: "Judge: 2 stopped" }).waitFor();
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
  await button("Show all 8").click();
  expect(await wiki.count()).toBe(5);
  await entry("https://charts.invalid/draw?loss=1").getByText("Stopped", { exact: true }).waitFor();
  // What may change something can't be allowed for good.
  expect(await entry("shop / other0").getByRole("button").allTextContents()).toEqual(["Always ask"]);
  await wiki.first().getByRole("button", { name: "Always allow wiki.invalid" }).click();
  await expect.poll(targets).toEqual(["wiki.invalid"]);
  await expect.poll(() => button("Always allow wiki.invalid").count()).toBe(0);
  await wiki.first().getByRole("link", { name: "Third" }).click();
  await page.getByRole("link", { name: "Judge: 6 passed" }).waitFor();
});

const stopped = () => page.getByRole("region", { name: "Stopped by the judge" });
const sends = (by: string, item: string) => ({ by, name: "shop-other0", args: { item } });

test("the user allows below the reply what the judge has stopped", { tags: ["SAFE-21", "SAFE-25"] }, async () => {
  const doubt = JSON.stringify({ allow: false, reason: "You haven't asked for an order." });
  const settings = { permissions: { mode: "auto" }, mcpServers: { shop: shop({ OTHERS: "1" }) } };
  const calls = [
    ...[sends("First", "pears"), readsPage("First"), sends("I allow this", "pears")],
    ...[sends("Second", "plums"), sends("Third", "limes")],
  ];
  await restartWith({ words: ["ok"], calls, judge: () => doubt }, settings);
  await open();
  await send("First");
  await stopped().getByText("The judge stopped this").waitFor();
  const go = stopped().getByRole("button", { name: /^Allow/ });
  expect(await go.isDisabled()).toBe(true);
  await stopped().getByRole("checkbox", { name: "https://wiki.invalid/a" }).check();
  await stopped().getByRole("checkbox", { name: "shop / other0" }).check();
  await stopped().getByRole("checkbox", { name: "https://wiki.invalid/a" }).uncheck();
  expect(await go.textContent()).toBe("Allow the chosen one once and go on");
  await go.click();
  await expect.poll(() => reply().count()).toBe(2);
  expect(await card().count()).toBe(0);
  await expect.poll(() => stopped().count()).toBe(0);
  const said = page.locator(".message.user").last();
  expect(await said.textContent()).toMatch(/^shop \/ other0\n[^]*pears[^]*I allow this\. Do exactly that, and go on\.$/);

  await send("Second");
  await stopped().getByText('"item": "plums"').waitFor();
  await stopped().getByText("You haven't asked for an order.").waitFor();
  await stopped().getByRole("button", { name: "Close" }).click();
  await expect.poll(() => stopped().count()).toBe(0);

  await page.getByRole("link", { name: "Judge: 3 stopped" }).click();
  await entry("pears").getByText("Stopped, then allowed by you").waitFor();
  await entry("plums").getByText("Stopped", { exact: true }).waitFor();
});

test("what an expert was stopped at can be allowed where tsukibito has asked it", { tags: ["SAFE-25"] }, async () => {
  addExpert("stock", "Stock keeper");
  const doubt = JSON.stringify({ allow: false, reason: "You haven't asked for an order." });
  const settings = { permissions: { mode: "auto" }, mcpServers: { shop: shop({ OTHERS: "1" }) } };
  const calls = [
    { name: "ask_expert", args: { expert: "stock", title: "Pears", message: "Order pears" }, by: "Do we have pears?" },
    ...[sends("Order pears", "pears"), sends("I allow this", "pears")],
  ];
  await restartWith({ words: ["ok"], calls, judge: () => doubt }, settings);
  await open();
  await send("Do we have pears?");
  await stopped().getByRole("button", { name: "Allow once and go on" }).click();
  await expect.poll(() => stopped().count()).toBe(0);
  await expect.poll(async () => (await get<ShownJudged[]>("/api/permissions/judged")).map(({ stopped }) => stopped)).toEqual(["done"]);
  // What the user has said to the expert shows here with its answer.
  await page.locator(".message.user", { hasText: "I allow this. Do exactly that, and go on." }).waitFor();
  expect(await card().count()).toBe(0);
});

test("the user chooses in the settings what the app always asks about", { tags: ["SAFE-26"] }, async () => {
  const calls = [sends("First", "pears"), sends("Second", "plums")];
  const settings = { permissions: { mode: "auto" }, mcpServers: { shop: shop({ OTHERS: "1" }) } };
  await restartWith({ words: ["ok"], calls }, settings);
  await open();
  await send("First");
  await reply().waitFor();
  await page.getByRole("link", { name: "Judge: 1 passed" }).click();
  const choice = permissions().getByRole("combobox", { name: "Ask about" });
  const all = "shop: all tools that don't say they only read";
  await expect.poll(() => choice.getByRole("option").allTextContents()).toEqual(["Choose a tool", all, "shop / other0"]);
  await choice.selectOption(all);
  await permissions().getByRole("button", { name: "Always ask", exact: true }).click();
  await button(`No longer always ask about ${all}`).waitFor();
  // Its own button is gone, because that covers it.
  expect(await button("Always ask about shop / other0").count()).toBe(0);
  await button(`No longer always ask about ${all}`).click();
  await button("Always ask about shop / other0").click();
  await button("No longer always ask about shop / other0").waitFor();

  await talkTo("tsukibito");
  await send("Second");
  await card().getByText("You want to be asked about this each time. The settings change that.").waitFor();
  expect(await card().getByRole("button").allTextContents()).toEqual(["Allow", "Deny"]);
  await card().getByRole("button", { name: "Allow" }).click();
  await reply().waitFor();

  // A new name of the server would end it without a word.
  await host.stop();
  await start({ mcpServers: {} });
  await open();
  await page.getByRole("link", { name: "Settings" }).click();
  await entry("shop / other0").getByText("The settings have no such MCP server any more.").waitFor();
});
