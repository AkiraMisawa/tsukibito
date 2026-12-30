import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { Allowed, ShownJudged } from "../shared/permissions.ts";
import { belowView, card, message, open, page, person, reply, send, tab, talkTo } from "./browser.ts";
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
/** Waits for the reply in another topic. That of the topic before stays above it. */
const secondReply = () => expect.poll(() => reply().count()).toBe(2);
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
  await secondReply();
  expect(await card().count()).toBe(0);
});

test("a tool that may change something can't be allowed for good", { tags: ["SAFE-16"] }, async () => {
  const calls = [{ name: "shop-stock", args: { item: "pears" } }];
  await restartWith({ words: ["ok"], calls }, { mcpServers: { shop: shop({}) } });
  await open();
  await send("How many?");
  await card().getByText("shop doesn't say that this tool only reads, so it can't be allowed for good.").waitFor();
  expect(await card().getByRole("button").allTextContents()).toEqual(["Allow once", "Allow stock in this conversation", "Deny", "Say why not"]);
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
  const ago = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  Object.assign(saved.always[1], { uses: 4, last: ago(100) });
  Object.assign(saved.always[0], { uses: 2, last: ago(3) });
  writeFileSync(path, JSON.stringify(saved));
  await start();

  await open();
  await page.getByRole("link", { name: "Settings" }).click();
  await button("Permissions").click();
  await entry("wiki.invalid").getByText(/^Since .+, used 2 times, last /).waitFor();
  // What holds for one repository stands in a line of its own, which opens.
  const publishing = entry("Opening pull requests and adding to them");
  expect(await publishing.isVisible()).toBe(false);
  await permissions().getByText("git.invalid/acme/pricer 1").click();
  await publishing.getByText(/^Since .+, not used yet$/).waitFor();
  await button("Take back git.invalid/acme/pricer").click();
  await publishing.getByText("Taken back", { exact: true }).waitFor();

  await button("Take back wiki.invalid").click();
  await entry("wiki.invalid").getByText("Taken back", { exact: true }).waitFor();
  expect(await targets()).toEqual([]);
  await button("Allow wiki.invalid again").click();
  await button("Take back wiki.invalid").waitFor();
  expect(await targets()).toEqual(["wiki.invalid"]);

  // What hasn't been used for long has ended, and can come back.
  const tools = entry("Tools of shop that only read");
  expect(await tools.isVisible()).toBe(false);
  await permissions().getByText("Ended, because it wasn't used 1").click();
  await tools.getByText(/^Ended .+, last used /).waitFor();
  await button("Allow shop again").click();
  await tools.getByText(/^Since .+, not used yet$/).waitFor();
  expect(await permissions().getByText("Ended, because it wasn't used").count()).toBe(0);
  expect(await targets()).toEqual(["wiki.invalid", "shop"]);

  const ahead = permissions().getByRole("textbox", { name: "Add a site" });
  await ahead.fill("*.invalid");
  await ahead.press("Enter");
  await permissions().getByRole("alert").getByText('"*.invalid" is no site.').waitFor();
  await ahead.fill("*.corp.invalid");
  await permissions().getByRole("button", { name: "Allow", exact: true }).click();
  await entry("*.corp.invalid").waitFor();
  expect(await ahead.inputValue()).toBe("");
  expect(await permissions().getByRole("alert").count()).toBe(0);

  await page.getByRole("searchbox").fill("add a site");
  await expect.poll(() => page.locator("[data-group]").count()).toBe(1);
  await permissions().waitFor();
});

test("a question allows all sites next to a page if the user chooses that", { tags: ["SAFE-16", "SAFE-29"] }, async () => {
  const calls = [["First", "a"], ["Second", "b"]].map(([by, name]) => ({
    ...{ by, name: "web_fetch", args: { url: `https://${name}.corp.invalid/` } },
  }));
  await restartWith({ words: ["ok"], calls });
  await open();
  await send("First");
  const range = card().getByRole("combobox", { name: "What to always allow" });
  const choices = ["Only a.corp.invalid", "All of *.corp.invalid"];
  await expect.poll(() => range.getByRole("option").allTextContents()).toEqual(choices);
  await card().getByText('"Always" holds for all of a.corp.invalid').waitFor();
  await range.selectOption("All of *.corp.invalid");
  await card().getByText('"Always" holds for all of *.corp.invalid').waitFor();
  await card().getByRole("button", { name: "Always allow" }).click();
  await reply().waitFor();
  expect(await targets()).toEqual(["*.corp.invalid"]);
  await talkTo("tsukibito");
  await send("Second");
  await secondReply();
  expect(await card().count()).toBe(0);
});

test("a conversation and the settings suggest to allow sites together", { tags: ["SAFE-29"] }, async () => {
  const site = (name: string) => ({ kind: "site", target: `${name}.corp.invalid`, since: new Date().toISOString(), uses: 7, last: new Date().toISOString() });
  const always = [site("a"), site("b")];
  const calls = [..."123456"].map((number) => ({ by: "First", name: "web_fetch", args: { url: `https://c.corp.invalid/${number}` } }));
  await restartWith({ words: ["ok"], calls, judge: () => ALLOWED }, { permissions: { mode: "auto" } });
  await host.stop();
  writeFileSync(join(home, "permissions.json"), JSON.stringify({ conversations: {}, always }));
  await start({ permissions: { mode: "auto" } });
  await open();
  await send("First");
  const suggestion = page.getByRole("region", { name: "Suggestion" });
  await suggestion.getByText("The experts have opened 20 pages of 3 sites there lately").waitFor();
  await suggestion.getByText("The 3 sites").click();
  expect(await suggestion.getByRole("listitem").allTextContents()).toEqual(["a.corp.invalid", "b.corp.invalid", "c.corp.invalid"]);
  await suggestion.getByRole("button", { name: "No", exact: true }).click();
  await page.getByText("Each page is checked automatically, as before.").waitFor();
  expect(await suggestion.count()).toBe(0);

  // The settings still offer it. One entry takes the place of two.
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await entry("You could allow all of *.corp.invalid").getByText("Lately 20 pages of 3 sites, and nothing was skipped").waitFor();
  await button("Always allow *.corp.invalid").click();
  await button("Take back *.corp.invalid").waitFor();
  expect(await button("Take back a.corp.invalid").count()).toBe(0);
  expect(await button("Always allow *.corp.invalid").count()).toBe(0);
  expect(await targets()).toEqual(["*.corp.invalid"]);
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

test("the mode and its model are chosen on the page", { tags: ["SAFE-19", "SAFE-22"] }, async () => {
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
  const model = permissions().getByRole("combobox", { name: "Model for the automatic mode" });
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

test("the user sees why they are asked, and what went ahead by itself", { tags: ["SAFE-19", "SAFE-21", "SAFE-24"] }, async () => {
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
  await card().getByText("Why it didn't go ahead by itself: The address has figures of yours in it.").waitFor();
  await card().getByRole("button", { name: "Deny" }).click();
  await reply().waitFor();
  await button("Automatic mode, 2 skipped").waitFor();
  await talkTo("tsukibito");
  await send("Second");
  await card().getByText("It couldn't be checked automatically, so this is up to you.").waitFor();
  await card().getByRole("button", { name: "Deny" }).click();
  await secondReply();
  await talkTo("tsukibito");
  await send("Third");
  await secondReply();
  expect(await card().count()).toBe(0);

  await button("Automatic mode").click();
  await checks().getByText("Went ahead: 6").waitFor();
  await checks().getByText("wiki.invalid 5").click();
  await checks().getByText("https://wiki.invalid/3", { exact: true }).waitFor();
  await checks().getByText("shop / other0 1").click();
  await checks().getByText('"item": "pears"').waitFor();
  await checks().getByText("You have asked for it").first().waitFor();

  await checks().getByRole("link", { name: "Permission settings" }).click();
  await expect.poll(async () => (await permissions().boundingBox())!.y).toBeLessThan(300);
  // The record is closed, because nobody has to look after it.
  expect(await entry("shop / other0").isVisible()).toBe(false);
  await permissions().getByText("What the automatic mode checked 8").click();
  const wiki = permissions().getByRole("listitem").filter({ hasText: "https://wiki.invalid/" });
  await entry("shop / other0").getByText('"item": "pears"').waitFor();
  await entry("shop / other0").getByText("You have asked for it").waitFor();
  expect(await wiki.count()).toBe(5);
  await entry("https://charts.invalid/draw?loss=1").getByText("Skipped", { exact: true }).waitFor();
  await wiki.first().getByRole("link", { name: "Third" }).click();
  await button("Automatic mode").waitFor();
});

const checks = () => page.getByRole("complementary", { name: "Checked automatically" });
const notDone = () => page.getByRole("region", { name: "Not done yet" });
const sends = (by: string, item: string) => ({ by, name: "shop-other0", args: { item } });

test("the user allows below the reply what the work still needs", { tags: ["SAFE-21", "SAFE-25"] }, async () => {
  const doubt = JSON.stringify({ allow: false, reason: "You haven't asked for an order." });
  const settings = { permissions: { mode: "auto" }, mcpServers: { shop: shop({ OTHERS: "1" }) } };
  const calls = [
    ...[sends("First", "pears"), readsPage("First")],
    ...[sends("I allow these", "pears"), readsPage("I allow these")],
    ...[sends("Second", "plums"), sends("Third", "limes")],
  ];
  await restartWith({ words: ["ok"], calls, judge: () => doubt }, settings);
  await open();
  await send("First");
  await notDone().getByText("https://wiki.invalid/a", { exact: true }).waitFor();
  await notDone().getByText('"item": "pears"').waitFor();
  await notDone().getByRole("button", { name: "Allow all 2 once and go on" }).click();
  await expect.poll(() => reply().count()).toBe(2);
  expect(await card().count()).toBe(0);
  await expect.poll(() => notDone().count()).toBe(0);
  const said = page.locator(".message.user").last();
  expect(await said.textContent()).toMatch(/shop \/ other0\n[^]*pears[^]*I allow these\. Do exactly that, and go on\.$/);

  await send("Second");
  await notDone().getByText('"item": "plums"').waitFor();
  await notDone().getByText("You haven't asked for an order.").waitFor();
  // It goes away without a click when the user goes on without it.
  await send("Third");
  await notDone().getByText('"item": "limes"').waitFor();
  expect(await notDone().getByText('"item": "plums"').count()).toBe(0);

  await button("Automatic mode, 4 skipped").click();
  const skipped = (text: string) => checks().getByRole("listitem").filter({ hasText: text });
  await skipped("pears").getByText("Skipped, then allowed by you").waitFor();
  await skipped("limes").getByRole("button", { name: "Allow once and go on" }).waitFor();
  expect(await skipped("plums").getByRole("button").count()).toBe(0);
});

test("what the agent got on without is only in the record", { tags: ["SAFE-21", "SAFE-25"] }, async () => {
  const doubt = JSON.stringify({ allow: false, reason: "You haven't asked for an order." });
  const settings = { permissions: { mode: "auto" }, mcpServers: { shop: shop({ OTHERS: "1" }) } };
  const calls = [sends("First", "pears"), readsPage("First"), sends("I allow this", "pears")];
  await restartWith({ words: ["ok"], calls, judge: (text) => (text.includes("other0") ? doubt : ALLOWED) }, settings);
  await open();
  await send("First");
  await button("Automatic mode, 1 skipped").click();
  await checks().getByText("Skipped: 1").waitFor();
  await reply().waitFor();
  expect(await notDone().count()).toBe(0);
  await page.keyboard.press("Escape");
  await expect.poll(() => checks().count()).toBe(0);

  await button("Automatic mode, 1 skipped").click();
  await checks().getByRole("button", { name: "Allow once and go on" }).click();
  await checks().getByText("Skipped, then allowed by you").waitFor();
  await expect.poll(() => reply().count()).toBe(2);
  expect(await card().count()).toBe(0);
  await checks().getByRole("button", { name: "Close" }).click();
  await expect.poll(() => checks().count()).toBe(0);
});

test("the settings lead back to where the user was reading", { tags: ["SCREEN-22"] }, async () => {
  const text = Array.from({ length: 80 }, (_, index) => `Paragraph ${index}.`).join("\n\n");
  await restartWith({ words: [text], calls: [readsPage("First")] }, { permissions: { mode: "auto" } });
  await open();
  const settingsLink = page.getByRole("link", { name: "Settings", exact: true });
  await settingsLink.click();
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await talkTo("tsukibito");
  await send("First");
  await reply().getByText("Paragraph 79.").waitFor();
  await expect.poll(belowView).toBeLessThan(2);

  const paragraph = reply().getByText("Paragraph 40.");
  const place = async () => Math.round((await paragraph.boundingBox())!.y);
  await paragraph.evaluate((element) => element.scrollIntoView({ block: "start" }));
  const before = await place();
  await button("Automatic mode").click();
  await checks().getByText("wiki.invalid 1").waitFor();
  expect(await place()).toBe(before);
  await checks().getByRole("link", { name: "Permission settings" }).click();
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect.poll(place).toBe(before);
  // What was open beside it is open again.
  await checks().getByText("wiki.invalid 1").waitFor();

  await settingsLink.click();
  await page.getByRole("searchbox", { name: "Search settings" }).press("Escape");
  await permissions().getByRole("radio", { name: /^Automatic/ }).press("Escape");
  await expect.poll(place).toBe(before);

  // Whoever was at the end gets there again.
  await message().press("Escape");
  await expect.poll(() => checks().count()).toBe(0);
  await page.getByRole("main").evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await settingsLink.click();
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await reply().waitFor();
  await expect.poll(belowView).toBeLessThan(2);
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
  await notDone().getByRole("button", { name: "Allow once and go on" }).click();
  await expect.poll(() => notDone().count()).toBe(0);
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
  await button("Automatic mode").click();
  await checks().getByRole("link", { name: "Permission settings" }).click();
  const choice = permissions().getByRole("combobox", { name: "Ask about" });
  const all = "shop: all tools that don't say they only read";
  await expect.poll(() => choice.getByRole("option").allTextContents()).toEqual(["Choose a tool", all, "shop / other0"]);
  await choice.selectOption(all);
  await permissions().getByRole("button", { name: "Always ask", exact: true }).click();
  await button(`No longer always ask about ${all}`).waitFor();
  await button(`No longer always ask about ${all}`).click();
  await expect.poll(() => choice.getByRole("option").allTextContents()).toContain(all);
  await choice.selectOption("shop / other0");
  await permissions().getByRole("button", { name: "Always ask", exact: true }).click();
  await button("No longer always ask about shop / other0").waitFor();

  await talkTo("tsukibito");
  await send("Second");
  await card().getByText("You want to be asked about this each time. The settings change that.").waitFor();
  expect(await card().getByRole("button").allTextContents()).toEqual(["Allow", "Deny", "Say why not"]);
  await card().getByRole("button", { name: "Allow" }).click();
  await secondReply();

  // A new name of the server would end it without a word.
  await host.stop();
  await start({ mcpServers: {} });
  await open();
  await page.getByRole("link", { name: "Settings" }).click();
  await entry("shop / other0").getByText("The settings have no such MCP server any more.").waitFor();
});
