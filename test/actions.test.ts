import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { ja } from "../shared/locales/ja.ts";
import { NOWHERE, signInAs, startFakeGitHub } from "./fake-github.ts";
import {
  card,
  cells,
  message,
  open,
  page,
  person,
  posts,
  reply,
  send,
  tab,
  talkTo,
  watchNotifications,
} from "./browser.ts";
import { addExpert, write } from "./folders.ts";
import {
  azure,
  changeSetting,
  createChat,
  get,
  home,
  host,
  post,
  restartWith,
  settle,
  start,
  watchUntil,
} from "./harness.ts";

// What the user can do with the buttons of the screen. What they lead to is checked in more detail
// by the tests that don't need a browser.

const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
const by = "Instructions for stock";
const mcp = (env = {}) => ({
  command: process.execPath,
  args: [join(import.meta.dirname, "fake-mcp.mjs")],
  env,
});

test(
  "a reply is stopped, a request marked as done, and a conversation deleted",
  { tags: ["CHAT-2", "CHAT-9", "REQ-2"] },
  async () => {
    addExpert("stock", "Stock");
    await restartWith({ words: ["One two ", "three"], until: new Promise(() => {}) });
    await open();
    await talkTo("Stock");
    await send("Count");
    await reply().getByText("One two").waitFor();
    await button("Stop").click();
    await button("Send").waitFor();
    expect(await reply().textContent()).not.toContain("three");

    const topic = page.locator(".topic");
    await topic.getByText("Needs you").waitFor();
    await button("Mark as done").click();
    await topic.getByText("Done").waitFor();

    await button("Delete").click();
    await topic.getByText("This can't be undone.").waitFor();
    await button("Cancel").click();
    await button("Delete").click();
    await button("Delete").click();
    await page.getByText("No requests yet").waitFor();
    expect(await get("/api/chats")).toEqual([]);
  },
);

test("the screen says where Copilot has not reported the cost", { tags: ["USAGE-4"] }, async () => {
  const credits = [null, 50, null];
  await startFakeGitHub(() => credits.shift()!);
  signInAs("one");
  await restartWith({ words: ["Yes"] }, NOWHERE);
  const project = (await (await post("/api/projects", { name: "Move" })).json()).id;
  const id = await createChat({ project, model: "gpt-x" });
  const other = await createChat({ model: "gpt-x" });
  for (const chat of [id, id, other]) {
    await post(`/api/chats/${chat}/messages`, { text: "Please", model: "gpt-x" });
    await watchUntil(chat, (s) => !s.running);
    await settle();
  }

  await open();
  const visit = async (place: string) => {
    await page.goto(`${page.url().split("#")[0]}#${place}`);
    await page.reload();
  };
  await visit(id);
  await page.getByText("210 tokens · 50+ AI credits").waitFor();
  await page.getByText("$0.50+ this month").waitFor();
  await visit(other);
  await page.getByText("105 tokens · AI credits unknown").waitFor();

  await tab("Usage").click();
  await expect.poll(() => page.locator(".total").textContent()).toBe("$0.50+");
  await page.getByText("GitHub Copilot has not reported: 2.").waitFor();
  expect(await page.getByText("The cost doesn't include").count()).toBe(0);
  await button("Project").click();
  await expect
    .poll(cells)
    .toEqual(["Move", "$0.500", "$0.500", "$0.000", "210", "1", "Without a project", "", "", "$0.000", "105", "1"]);
});

test(
  "the user sees what a question is about before answering it",
  { tags: ["SAFE-2", "SAFE-4", "SAFE-7", "EXPERT-10", "AUTO-7"] },
  async () => {
    const facts = join(addExpert("stock", "Stock"), "knowledge", "facts.md");
    const expert = {
      ...{ id: "billing", name: "Billing", description: "Sends bills", instructions: "Be exact" },
      ...{ skills: [], knowledge: [] },
    };
    const when = { kind: "schedule", time: "07:30", days: [1, 5] };
    const trigger = { expert: "stock", title: "Morning count", message: "Count the pears", when };
    const edit = { path: facts, old_str: "Body", new_str: "Heart" };
    await restartWith(
      {
        words: ["Certainly"],
        calls: [
          { by, name: "edit", args: edit },
          { name: "shop-stock", args: { item: "pears" } },
          { name: "save_expert", args: expert },
          { name: "save_trigger", args: { ...trigger, effort: "low" } },
        ],
      },
      { mcpServers: { shop: mcp() } },
    );
    await open();
    await send("Do it all");
    const heading = (name: string) => card().getByRole("heading", { name });
    const has = async (...texts: string[]) => {
      for (const text of texts) await card().getByText(text).waitFor();
    };

    await heading("May I run this tool?").waitFor();
    await has("shop / stock", '"item": "pears"');
    await button("Allow stock in this conversation").click();

    await heading('May I create the expert "Billing"?').waitFor();
    await has("Sends bills", "Be exact");
    await button("Deny").click();

    await heading("May I let Stock start this by itself?").waitFor();
    await has("Morning count", "Mon, Fri at 07:30", "Effort: Low", "Count the pears");
    await has("Up to 200,000 tokens per run and 3 runs per day");
    await button("Allow").click();
    await reply().getByText("Certainly").waitFor();
    expect(await get("/api/experts")).toMatchObject([{ id: "stock" }]);

    await talkTo("Stock");
    await send("Write it down");
    await heading("May I write this down?").waitFor();
    await has("facts.md");
    expect(await card().locator(".minus").textContent()).toBe("-Body of the facts about stock\n");
    expect(await card().locator(".plus").textContent()).toBe("+Heart of the facts about stock\n");
    expect(readFileSync(facts, "utf8")).toContain("Body");
    await button("Allow once").click();
    await reply().getByText("Certainly").waitFor();
    expect(readFileSync(facts, "utf8")).toContain("Heart");
  },
);

test(
  "automatic work is changed, switched off, stopped as a whole and deleted",
  { tags: ["AUTO-4", "AUTO-5"] },
  async () => {
    addExpert("stock", "Stock");
    addExpert("billing", "Billing");
    await open();
    await tab("Automatic work").click();
    const work = page.getByRole("region", { name: "Automatic work" });
    await button("Add automatic work").click();
    await page.getByRole("combobox", { name: "Expert", exact: true }).selectOption("Stock");
    await page.getByLabel("Title").fill("Morning count");
    await page.getByLabel("What to do").fill("Count the pears");
    await page.getByLabel("Mon", { exact: true }).check();
    await page.getByLabel("Tue", { exact: true }).check();
    await page.getByLabel("Fri", { exact: true }).check();
    await page.getByLabel("Tue", { exact: true }).uncheck();
    await button("Save").click();
    await work.getByText("Mon, Fri at 09:00").waitFor();

    await button("Edit").click();
    await page
      .getByRole("combobox", { name: "When", exact: true })
      .selectOption("When a file is complete");
    await page.getByLabel(/^File/).fill("counts.csv");
    await page.getByLabel("Effort").selectOption("High");
    await page.getByLabel("Tokens per run, at most").fill("50000");
    await page.getByLabel("Runs per day, at most").fill("2");
    await button("Save").click();
    await page.getByRole("alert").getByText("Write the whole path instead of").waitFor();
    const path = join(home, "counts.csv");
    await page.getByLabel(/^File/).fill(path);
    await button("Save").click();
    await work.getByText(`When ${path} is complete`).waitFor();
    await work.getByText("Up to 50,000 tokens per run and 2 runs per day").waitFor();
    await work.getByText("Effort: High").waitFor();

    const isOn = work.getByRole("switch", { name: 'Start "Morning count" automatically' });
    await isOn.click();
    await expect.poll(() => isOn.getAttribute("aria-checked")).toBe("false");
    await button("Stop all").click();
    await work.getByText("All automatic work is stopped.").waitFor();
    expect(await get("/api/triggers")).toMatchObject({
      paused: true,
      triggers: [{ enabled: false, when: { kind: "files", path }, effort: "high" }],
    });
    await button("Resume").click();
    await button("Stop all").waitFor();

    await button("Delete").click();
    await button("Cancel").click();
    await button("Delete").click();
    await button("Delete").click();
    await work.getByText("Nothing is set up yet.").waitFor();
    expect(await get("/api/triggers")).toEqual({ paused: false, triggers: [] });
  },
);

test(
  "when something fails, the reason is shown and what the user typed stays",
  { tags: ["SCREEN-11", "CONF-6"] },
  async () => {
    const mcpServers = { broken: { command: "tsukibito-no-such-command" } };
    await restartWith({ words: ["Certainly"] }, { mcpServers });
    await open();
    await message().fill("Hello");
    await page.route("**/messages", (route) => route.abort());
    await button("Send").click();
    await page.getByRole("alert").getByText("The app can't be reached.").waitFor();
    expect(await message().inputValue()).toBe("Hello");

    await page.unroute("**/messages");
    await button("Send").click();
    await reply().getByText("Certainly").waitFor();
    await page.getByText("The MCP server broken is not connected:").waitFor();
    expect(await page.getByRole("alert").count()).toBe(0);
  },
);

test(
  "models are set up on the settings page and chosen for a message and an expert",
  { tags: ["CONF-7", "CONF-9", "CONF-13", "CHAT-3"] },
  async () => {
    const profile = join(addExpert("stock", "Stock", "effort: low\n"), "EXPERT.md");
    const shared = readFileSync(profile, "utf8");
    const saved = () => JSON.parse(readFileSync(join(home, "config.json"), "utf8"));
    await host.stop();
    await start({ azure: undefined });
    await open();
    await page.getByText("No model is available.").waitFor();
    await page.getByRole("link", { name: "Open settings" }).click();
    await page.getByRole("textbox", { name: "Endpoint" }).fill(azure.url);
    await page.getByRole("textbox", { name: "Models" }).fill("gpt-5 = first\n\ngpt-4.1");
    await page.getByRole("heading", { name: "Models" }).first().click();
    const first = page.getByRole("combobox", { name: "Model for new conversations" });
    await first.selectOption("azure/gpt-4.1");
    await first.locator("..").getByText("Saved").waitFor();
    const model = page.getByRole("combobox", { name: "Model", exact: true });
    expect(saved()).toMatchObject({
      azure: { models: [{ id: "gpt-5", deployment: "first" }, { id: "gpt-4.1" }] },
      defaultModel: "azure/gpt-4.1",
    });

    await talkTo("tsukibito");
    await expect.poll(() => model.inputValue()).toBe("azure/gpt-4.1");
    await model.selectOption("azure/gpt-5");
    await send("Hello");
    await reply().getByText("Certainly").waitFor();
    expect(azure.requests.at(-1)!.body.model).toBe("first");

    await person("Stock").click();
    await tab("Settings").click();
    // The page before has a choice of the model too, so wait for this one.
    await page.getByRole("heading", { name: "What it takes care of" }).waitFor();
    await model.selectOption("azure/gpt-5");
    await expect.poll(() => saved().experts).toEqual({ stock: { model: "azure/gpt-5" } });
    const effort = page.getByRole("combobox", { name: "Effort" });
    await effort.getByRole("option", { name: "As recommended for this expert (Low)" }).waitFor({ state: "attached" });
    await effort.selectOption("high");
    await expect.poll(() => saved().experts.stock.effort).toBe("high");
    expect(readFileSync(profile, "utf8")).toBe(shared);
  },
);

test("the user says on the page of an expert which folders it may read", { tags: ["EXPERT-14"] }, async () => {
  addExpert("stock", "Stock", `folders: [${home}, pricer]\n`);
  const folders = () =>
    JSON.parse(readFileSync(join(home, "config.json"), "utf8")).experts?.stock.folders;
  await open();
  await talkTo("Stock");
  const notice = page.getByText("This expert can't read these folders yet:");
  await notice.getByText("pricer").waitFor();
  await notice.locator("..").getByRole("link", { name: "Open settings" }).click();

  await button(`Allow reading ${home}`).click();
  await expect.poll(folders).toEqual({ [home]: home });
  const place = page.getByRole("textbox", { name: "Where pricer is" });
  await place.fill("~/pricer");
  await place.press("Enter");
  await expect.poll(folders).toEqual({ [home]: home, pricer: "~/pricer" });
  await expect.poll(() => page.getByText("Not allowed yet").count()).toBe(0);

  await tab("Conversation").click();
  await page.locator(".when").waitFor();
  expect(await notice.count()).toBe(0);
});

test(
  "accounts are added, chosen and signed out on the settings page",
  { tags: ["CONF-10", "CONF-14"] },
  async () => {
    await host.stop();
    signInAs("one", "two");
    await start(NOWHERE);
    await open();
    await page.getByRole("link", { name: "Settings" }).click();
    const account = (name: string) => page.getByRole("listitem").filter({ hasText: name });
    await account("two").getByRole("button", { name: "Sign out" }).click();
    await account("two").waitFor({ state: "detached" });
    await account("one").waitFor();
    expect(await get("/api/accounts")).toMatchObject({ accounts: [{ login: "one" }] });

    await button("Add another account").click();
    const link = page.getByRole("link", { name: "Continue on GitHub" });
    expect(await link.getAttribute("href")).toContain("https://a.invalid/login/oauth/authorize");

    // Only GitHub can tell which accounts may be used, so the answer of the server is made up here.
    const view = (active: string) => ({
      accounts: ["one", "two"].map((login) => ({
        ...{ id: login, login, host: "a.invalid", active: login === active, canUse: true },
        problem: null,
      })),
      ...{ signInUrl: null, problem: null },
    });
    let active = "one";
    await page.route("**/api/accounts", (route) => route.fulfill({ json: view(active) }));
    await page.route("**/api/accounts/two/use", async (route) => {
      active = "two";
      await route.fulfill({ status: 204 });
    });
    await account("one").getByText("In use").waitFor();
    expect(await account("one").getByRole("button", { name: "Use this account" }).count()).toBe(0);
    await account("two").getByRole("button", { name: "Use this account" }).click();
    await account("two").getByText("In use").waitFor();
  },
);

test(
  "the user hears when automatic work has a question or fails, and what it cost",
  { tags: ["AUTO-6", "AUTO-8", "AUTO-9", "USAGE-3"] },
  async () => {
    addExpert("stock", "Stock");
    const ask = { name: "web_fetch", args: { url: "https://a.invalid/" }, by };
    const prices = { "gpt-5": { input: 10_000, cached: 10_000, output: 0 } };
    await restartWith({ words: ["Certainly"], calls: [ask], refuse: "Count the bags" }, { prices });
    const { told, clickLast } = await watchNotifications();
    await open();
    await tab("Automatic work").click();
    await button("Turn on notifications").click();
    const add = async (title: string, message: string) => {
      await button("Add automatic work").click();
      await page.getByLabel("Title").fill(title);
      await page.getByLabel("What to do").fill(message);
      await button("Save").click();
      const added = page.locator(".trigger", { hasText: title });
      await added.getByRole("button", { name: "Run now" }).click();
    };
    await add("Pears", "Count the pears");
    await expect.poll(told).toEqual(["Pears: Needs you"]);
    // After loading the page again, the user has not been told the same again.
    await page.reload();
    await person("Stock").getByText("Needs you").waitFor();
    expect(await told()).toEqual([]);
    await person("Stock").click();
    await button("Deny").click();
    await reply().getByText("Certainly").waitFor();

    await tab("Automatic work").click();
    await add("Bags", "Count the bags");
    await expect.poll(async () => (await told()).at(-1)).toContain("out of order");
    await clickLast();
    await page.getByText("Started by itself").waitFor();
    expect(await page.getByText("out of order").count()).toBe(1);

    await person("tsukibito").click();
    await tab("Usage").click();
    // Two replies to 100 tokens each
    await expect.poll(() => page.locator(".total").textContent()).toBe("$2.00");
    await expect.poll(cells).toEqual(["Stock", "$2.000", "$0.000", "$2.000", "210"]);
    expect(await page.getByText("The cost doesn't include").count()).toBe(0);

    await changeSetting("prices");
    await page.reload();
    await page.getByText("The cost doesn't include gpt-5").waitFor();
    await page.getByRole("link", { name: "Add it to the settings" }).click();
    await page.getByRole("link", { name: "Open in VS Code" }).waitFor();
  },
);

test(
  "a request shows what it is doing, that it goes on, and what it used",
  { tags: ["CHAT-10", "REQ-5", "TOKEN-5"] },
  async () => {
    addExpert("stock", "Stock");
    const calls = [
      { name: "tool_search_tool", args: { query: "stock" }, by },
      { name: "shop-stock", args: { item: "pears" }, by },
      { name: "finish_request", args: { conclusion: "It is three" }, by },
    ];
    const shop = mcp({ DELAY_MS: "2000" });
    await restartWith({ words: ["Three boxes"], calls }, { mcpServers: { shop } });
    await open();
    await talkTo("Stock");
    await send("Count the pears");
    await button("Allow once").click();
    await page.getByText("Running shop / stock").waitFor();

    await talkTo("tsukibito");
    const progress = page.getByRole("main").getByRole("listitem");
    await progress.getByText("Stock is working on it.").waitFor();
    await page.getByRole("main").getByText("Nothing needs your decision now.").waitFor();
    // It ends while the user looks at something else, so the start page names it until it was seen.
    await progress.filter({ hasText: "It is three" }).getByRole("link").click();
    await reply().getByText("Three boxes").waitFor();
    // Four replies to 100 tokens each
    expect(await page.locator(".usage").textContent()).toBe("420 tokens · first");
    await talkTo("tsukibito");
    await expect.poll(() => progress.count()).toBe(0);
  },
);

test(
  "the user goes on with tsukibito while experts work, and reads their answers there",
  { tags: ["CHAT-11", "EXPERT-3", "REQ-2", "REQ-6", "AUTO-9"] },
  async () => {
    addExpert("stock", "Stock");
    const count = (title: string) => ({
      by: "ask_expert",
      name: "ask_expert",
      args: { expert: "stock", title, message: `Count the ${title}` },
    });
    const calls = [
      [count("Pears"), count("Apples")],
      { name: "finish_request", args: { conclusion: "It is three" }, by },
    ];
    const words = ["Three ", "boxes ", "and ", "a ", "bag"];
    const goesOn = Promise.withResolvers<void>();
    await restartWith({ words, until: goesOn.promise, calls }, { parallelRequests: 1 });
    const { told, clickLast } = await watchNotifications();
    await open();
    await page.evaluate(() => Notification.requestPermission());
    await send("Count both");
    await page.getByText("Stock is working on it.").waitFor();
    await page.getByText("Stock begins as soon as another request has ended.").waitFor();

    const unsent = page.locator(".unsent");
    const bags = unsent.filter({ hasText: "And the bags" });
    await send("Thanks");
    await send("And the bags");
    await bags.getByText("Goes out after this reply").waitFor();
    await bags.getByRole("button", { name: "Take back" }).click();
    await expect.poll(() => bags.count()).toBe(0);
    goesOn.resolve();
    await expect.poll(() => unsent.count()).toBe(0);
    await page.locator(".message.user", { hasText: "Thanks" }).waitFor();
    expect(await page.getByText("And the bags").count()).toBe(0);

    // The user is looking at the answers here.
    await expect.poll(() => posts().count()).toBe(2);
    expect(await told()).toEqual([]);

    await tab("Usage").click();
    const ends = Promise.withResolvers<void>();
    await restartWith({ words: ["Four"], until: ends.promise, calls: [count("Plums")] });
    await talkTo("tsukibito");
    await send("Count the plums");
    await page.getByRole("main").getByText("Plums").first().waitFor();
    await tab("Usage").click();
    await message().waitFor({ state: "detached" });
    ends.resolve();
    await expect.poll(told).toEqual(["Plums: Needs you"]);
    await clickLast();
    await page.locator("main .line", { hasText: "Plums" }).getByText("Needs a reply.").waitFor();
  },
);

test("what is typed while a message is being sent stays", { tags: ["CHAT-11"] }, async () => {
  await open();
  await send("One");
  await reply().waitFor();

  const arrived: (() => void)[] = [];
  await page.route("**/messages", async (route) => {
    await new Promise<void>((resolve) => arrived.push(resolve));
    await route.continue();
  });
  const sent = page.locator(".message.user");
  await send("Two");
  await message().fill("Three");
  await expect.poll(() => arrived.length).toBe(1);
  arrived[0]!();
  await button("Send").click();
  await message().press("End");
  await message().pressSequentially(" and four");
  await expect.poll(() => arrived.length).toBe(2);
  arrived[1]!();
  await sent.getByText("Three", { exact: true }).waitFor();
  await expect.poll(() => message().inputValue()).toBe(" and four");
  expect(await sent.allTextContents()).toEqual(["One", "Two", "Three"]);
});

test("a conversation says that it goes on after the app was closed", { tags: ["REQ-7"] }, async () => {
  await restartWith({ words: ["a", "b"], until: new Promise(() => {}) });
  await open();
  await send("Count");
  await reply().waitFor();
  await restartWith({ words: ["Three"] });
  await page.reload();
  await page.getByText("This was interrupted in the middle.").waitFor();
  await reply().getByText("Three").waitFor();
});

test("the list leads to a new expert", { tags: ["EXPERT-12"] }, async () => {
  await open();
  await page.getByRole("link", { name: "Create an expert" }).first().click();
  await expect.poll(() => message().inputValue()).toMatch(/^I want a new expert/);
});

test("says so when a conversation doesn't exist", { tags: ["SCREEN-11"] }, async () => {
  await open();
  await page.evaluate(() => void (location.hash = "unknown"));
  await page.getByText("This conversation doesn't exist.").waitFor();
});

test("an expert is called what it is called in the language of the screen", { tags: ["EXPERT-18"] }, async () => {
  const about = (name: string, more = "") => `---\nname: ${name}\ndescription: About ${name}\n${more}---\n\nBe exact.\n`;
  write("experts/stock/EXPERT.md", about("Stock keeper", "translations:\n  ja: { name: Zaiko, description: Souko }\n"));
  write("experts/wind/EXPERT.md", about("Wind", "translations:\n  de: { name: Wetter, description: Wind }\n"));
  await open();
  await person("Stock keeper").getByText("About Stock keeper").waitFor();
  await restartWith({ words: ["ok"] }, { language: "ja" });
  await page.reload();
  const link = (name: string) => page.getByRole("navigation").getByRole("link", { name });
  await link("Zaiko").getByText("Souko").waitFor();
  await link("Wind").getByText("About Wind").waitFor();
  // Whichever name the user calls it by, tsukibito knows whom they mean.
  await page.getByRole("textbox").fill("Ask Zaiko");
  await page.getByRole("button", { name: ja.composer.send, exact: true }).click();
  await reply().getByText("ok").waitFor();
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("- stock: Stock keeper, Zaiko. About Stock keeper");
});

test("an expert with a mistake says what it is", { tags: ["EXPERT-2"] }, async () => {
  write("experts/stock/notes.md", "");
  await open();
  await person("stock").click();
  await page.getByText("This expert can't be used. The folder has no EXPERT.md.").waitFor();
  await message().fill("Hello");
  expect(await button("Send").isDisabled()).toBe(true);
});
