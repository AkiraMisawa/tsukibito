import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { createServer as createHttpServer, type Server } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { type Browser, chromium, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { build } from "vite";
import { ja } from "../shared/locales/ja.ts";
import { startFakeClaude } from "./fake-claude.ts";
import { addExpert, write } from "./folders.ts";
import { app, azure, home, restartWith } from "./harness.ts";
import { JAPANESE_CONFIRMED, JAPANESE_TYPED } from "./multilingual.ts";

// Drives the real screen in Google Chrome. CHROME_PATH points to another Chromium if there is none.

const WINDOWS = process.platform === "win32";

let browser: Browser;
let page: Page;
let server: Server;

beforeAll(async () => {
  // As `npm start` does. Vitest would make it a development build, which behaves differently.
  vi.stubEnv("NODE_ENV", "production");
  await build({ logLevel: "error" });
  vi.unstubAllEnvs();
  browser = await chromium.launch({ channel: "chrome", executablePath: process.env.CHROME_PATH });
});
afterAll(() => browser?.close());

beforeEach(async () => {
  page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  page.on("dialog", (dialog) => dialog.accept());
});
afterEach(async () => {
  await page.close();
  server?.close();
});

/** Opens the screen on the server that the harness has started. */
async function open(): Promise<void> {
  // The harness may restart the app, so look it up for every request.
  const fetch = (request: Request) => app.fetch(request);
  server = serve({ fetch, hostname: "127.0.0.1", port: 0 }) as Server;
  await once(server, "listening");
  await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
}

const message = () => page.getByRole("textbox", { name: "Message" });
const reply = () => page.locator(".message.assistant");
/** How many pixels of the conversation are below what the screen shows */
const belowView = () =>
  page.getByRole("main").evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight);
const card = () => page.getByRole("region", { name: "Question" });
/** tsukibito or an expert in the list on the left */
const person = (name: string) =>
  page.getByRole("navigation", { name: "tsukibito and the experts" }).getByRole("link", { name });
/** One of the views on whoever has been chosen there */
const tab = (name: string) =>
  page.getByRole("navigation", { name: "Views" }).getByRole("link", { name, exact: true });
const cells = () => page.getByRole("main").getByRole("gridcell").allTextContents();

/** Notes every name that stands above the conversation from now on. */
async function watchHeading(): Promise<() => Promise<string[]>> {
  const names = await page.evaluateHandle(() => {
    const names = new Set<string>();
    const note = () => names.add(document.querySelector("h1")!.textContent);
    note();
    new MutationObserver(note).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    return names;
  });
  return () => names.evaluate((names) => [...names]);
}

/** Opens a new conversation with someone. What is typed before it is there would be lost. */
async function talkTo(name: string): Promise<void> {
  await person(name).click();
  await page.locator(".stage", { hasText: name }).locator(".when").waitFor();
}

/** Enter does nothing until the models have loaded, so wait for that before pressing it. */
const readyToSend = () => page.getByRole("button", { name: "Send", disabled: false }).waitFor();

async function send(text: string): Promise<void> {
  await message().fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

test(
  "Enter sends, but not with Shift or while confirming Japanese input",
  { tags: ["SCREEN-2", "SCREEN-3", "SCREEN-6"] },
  async () => {
    await open();
    await message().fill("one");
    await readyToSend();
    await message().press("Shift+Enter");
    await page.keyboard.type("two ");
    const ime = await page.context().newCDPSession(page);
    await ime.send("Input.imeSetComposition", {
      text: JAPANESE_TYPED,
      selectionStart: 3,
      selectionEnd: 3,
    });
    const enter = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 229 };
    await ime.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...enter });
    await ime.send("Input.insertText", { text: JAPANESE_CONFIRMED });
    const text = `one\ntwo ${JAPANESE_CONFIRMED}`;
    expect(await message().inputValue()).toBe(text);
    expect(azure.requests).toHaveLength(0);

    await message().press("Enter");
    await reply().getByText("Certainly").waitFor();
    expect(await page.locator(".message.user").textContent()).toBe(text);

    const asked = page.waitForEvent("dialog");
    await page.reload();
    expect((await asked).type()).toBe("beforeunload");
    await reply().getByText("Certainly").waitFor();
  },
);

test(
  "files are attached with the button, by dropping, and by pasting",
  { tags: ["SCREEN-4"] },
  async () => {
    await open();
    const chosen = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Attach" }).click();
    const file = (name: string) => ({
      name,
      mimeType: "text/plain",
      buffer: Buffer.from(`in ${name}`),
    });
    await (await chosen).setFiles(file("button.txt"));
    await page.evaluate(() => {
      const carry = (name: string) => {
        const data = new DataTransfer();
        data.items.add(new File([`in ${name}`], name, { type: "text/plain" }));
        return data;
      };
      const options = { bubbles: true, cancelable: true };
      const dropped = new DragEvent("drop", { ...options, dataTransfer: carry("drop.txt") });
      document.body.dispatchEvent(dropped);
      const pasted = new ClipboardEvent("paste", { ...options, clipboardData: carry("paste.txt") });
      document.querySelector("textarea")!.dispatchEvent(pasted);
    });
    await page.locator(".composer .file").nth(2).waitFor();
    await readyToSend();
    await message().press("Enter");
    await reply().getByText("Certainly").waitFor();
    const sent = JSON.stringify(azure.requests[0]!.body.input);
    for (const name of ["button", "drop", "paste"]) expect(sent).toContain(`in ${name}.txt`);
  },
);

test(
  "a question from an expert is answered where the work was asked for",
  { tags: ["REQ-1", "REQ-3"] },
  async () => {
    const folder = addExpert("stock", "Stock");
    const pears = join(folder, "knowledge", "pears.md");
    await restartWith({
      words: ["Three ", "boxes"],
      calls: [
        {
          by: "ask_expert",
          name: "ask_expert",
          args: { expert: "stock", title: "Count", message: "Count" },
        },
        {
          by: "Instructions for stock",
          name: "create",
          args: { path: pears, file_text: "Counted in bags" },
        },
        {
          by: "Instructions for stock",
          name: "finish_request",
          args: { conclusion: "It is three" },
        },
      ],
    });
    await open();
    await send("Count, please");
    await card().getByText("Counted in bags").waitFor();
    await card().getByRole("button", { name: "Allow once" }).click();
    await reply().getByText("Three boxes").waitFor();
    expect(existsSync(pears)).toBe(true);

    await person("Stock").click();
    await tab("Requests").click();
    const date = expect.stringMatching(/\d:\d\d/);
    await expect.poll(cells).toEqual(["Done", "Count", "It is three", "tsukibito", date]);
    await page.getByRole("main").getByRole("link", { name: "Count" }).click();
    await reply().getByText("Three boxes").waitFor();
  },
);

test(
  "what needs the user comes first everywhere, until it is answered",
  { tags: ["REQ-5", "EXPERT-8", "CHAT-7", "CHAT-8"] },
  async () => {
    const by = "Instructions for stock";
    const path = join(addExpert("stock", "Stock"), "knowledge", "pears.md");
    await restartWith({
      words: ["Three boxes"],
      calls: [
        { by, name: "create", args: { path, file_text: "Counted in bags" } },
        { by, name: "finish_request", args: { conclusion: "It is three" } },
        { by: "Read it", name: "web_fetch", args: { url: "https://a.invalid/" } },
      ],
    });
    await open();
    await page.getByRole("main").getByText("Nothing needs your decision now.").waitFor();
    await talkTo("Stock");
    const seen = await watchHeading();
    await send("Count");
    await card().waitFor();
    expect(await seen()).toEqual(["Stock"]);
    await talkTo("tsukibito");
    await send("Hello");
    await reply().getByText("Three boxes").waitFor();

    await tab("All requests").click();
    const titles = () => page.getByRole("main").getByRole("gridcell").getByRole("link");
    await expect.poll(() => titles().allTextContents()).toEqual(["Count", "Hello"]);
    await page.getByRole("searchbox").fill("hello");
    await expect.poll(() => titles().allTextContents()).toEqual(["Hello"]);

    await talkTo("tsukibito");
    const asked = (by: string) =>
      page
        .getByRole("listitem")
        .filter({ hasText: `${by} asks:` })
        .getByRole("link");
    expect(await asked("Stock").textContent()).toBe("Count");
    await person("Stock").click();
    await card().getByRole("button", { name: "Allow once" }).click();
    await reply().getByText("Three boxes").waitFor();

    // With nothing open, the expert is ready for a new request.
    await talkTo("Stock");
    await page.getByRole("heading", { name: "Recent requests" }).waitFor();
    expect(await reply().count()).toBe(0);
    await talkTo("tsukibito");
    await page.getByRole("main").getByText("Nothing needs your decision now.").waitFor();

    // tsukibito has questions too.
    await send("Read it");
    await card().waitFor();
    await talkTo("tsukibito");
    await page.getByRole("main").getByText("1 thing needs your decision.").waitFor();
    await asked("tsukibito").click();
    await card().waitFor();
  },
);

test("the user reads what an expert has written down", { tags: ["KNOW-4"] }, async () => {
  addExpert("stock", "Stock");
  await open();
  await talkTo("Stock");
  await tab("What it knows").click();
  await page.getByRole("main").getByRole("link", { name: "index" }).click();
  // Links between the files lead to the next one on the same page.
  await page.getByRole("complementary").getByRole("link", { name: "facts" }).click();
  await page.getByRole("complementary").getByText("Body of the facts about stock").waitFor();
});

test("every page fits a narrow screen", { tags: ["SCREEN-10"] }, async () => {
  addExpert("stock", "Stock");
  await page.setViewportSize({ width: 360, height: 640 });
  await open();
  await send("Hello");
  await reply().getByText("Certainly").waitFor();
  const tooWide = () =>
    page.getByRole("main").evaluate((main) => {
      const all = [main, document.documentElement];
      return Math.max(...all.map((e) => e.scrollWidth - e.clientWidth));
    });
  expect(await tooWide()).toBeLessThanOrEqual(0);
  const views = {
    tsukibito: ["All requests", "Automatic work", "Usage"],
    Stock: ["Requests", "Automatic work", "What it knows", "Settings"],
  };
  for (const [name, tabs] of Object.entries(views)) {
    expect(await person(name).isVisible()).toBe(false);
    await page.getByRole("button", { name: "Menu" }).click();
    await talkTo(name);
    for (const each of tabs) {
      await tab(each).click();
      await expect.poll(() => tab(each).getAttribute("aria-current")).toBe("page");
      expect(await tooWide(), each).toBeLessThanOrEqual(0);
    }
  }
});

test(
  "the language and the instructions can be changed in the settings",
  { tags: ["SCREEN-5", "CONF-7"] },
  async () => {
    await open();
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByLabel("Instructions for every conversation").fill("Always rhyme.");
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByText("Saved", { exact: true }).waitFor();
    await page.getByLabel("Language").selectOption("ja");
    await page.getByRole("link", { name: ja.manager }).click();
    await page.getByRole("textbox", { name: ja.composer.label }).fill("Hello");
    await page.getByRole("button", { name: ja.composer.send }).click();
    await reply().getByText("Certainly").waitFor();
    expect(JSON.stringify(azure.requests[0]!.body)).toContain("Always rhyme.");
  },
);

test(
  "a chart says where its numbers come from, and the end stays in view when it appears",
  { tags: ["CHART-4", "CHART-5", "SCREEN-8"] },
  async () => {
    const data = createHttpServer((_, res) => res.end("month,boxes\nJan,3\nFeb,5\n"));
    data.listen(0, "127.0.0.1");
    await once(data, "listening");
    const url = `http://127.0.0.1:${(data.address() as AddressInfo).port}/boxes.csv`;
    const draw = (title: string, args: object) => ({
      name: "draw_graph",
      args: { title, ...args },
    });
    await restartWith({
      words: ["Certainly"],
      calls: [draw("From a site", { url }), draw("From the AI", { csv: "month,boxes\nJan,4\n" })],
    });
    // Hold the charts back until the text is there, as on a slow computer.
    const textShown = Promise.withResolvers<void>();
    await page.route(/GraphView/, async (route) => {
      await textShown.promise;
      await route.continue();
    });

    await open();
    await send("Draw");
    await card().getByRole("button", { name: "Allow once" }).click();
    await reply().getByText("Certainly").waitFor();
    data.close();
    textShown.resolve();
    const chart = (title: string) => page.getByRole("figure").filter({ hasText: title });
    for (const title of ["From a site", "From the AI"]) {
      await chart(title).locator("svg, canvas").first().waitFor();
    }
    expect(await chart("From a site").getByRole("link").getAttribute("href")).toBe(url);
    await chart("From a site").getByText("read on").waitFor();
    await chart("From the AI").getByText("The AI wrote these numbers itself").waitFor();
    await expect.poll(belowView).toBeLessThan(2);
  },
);

test("a reply does not move what the user has scrolled up to", { tags: ["SCREEN-8"] }, async () => {
  const words = Array.from({ length: 100 }, (_, line) => `Line ${line}\n\n`);
  await restartWith({ words, delayMs: 20 });
  await open();
  await send("Count");
  await reply().getByText("Line 30").waitFor();
  const position = () => page.getByRole("main").evaluate((e) => e.scrollTop);
  await page.getByRole("main").hover();
  await page.mouse.wheel(0, -100_000);
  await expect.poll(position).toBeLessThan(100);
  await reply().getByText("Line 99").waitFor();
  expect(await position()).toBeLessThan(100);

  await send("Again");
  await expect.poll(belowView).toBeLessThan(2);
});

test(
  "a table with numbers is sorted, filtered, added up and copied",
  { tags: ["SCREEN-7"] },
  async () => {
    const plain = "| Fruit | Colour |\n|---|---|\n| Pear | Green |\n\n";
    const numbers = "| Fruit | Boxes |\n|---|---|\n| Pear | 1,200 |\n| Plum | 7 |\n| Fig | 30 |\n";
    await restartWith({ words: [plain, numbers] });
    await open();
    await send("How many?");
    // The parts of the grid belong to it by aria-owns, so look for them in the reply.
    const cells = () => reply().getByRole("gridcell").allTextContents();
    // The header takes the clicks on its buttons, so don't wait for them to be on top.
    const openMenu = () =>
      reply().getByRole("button", { name: "Column menu" }).last().click({ force: true });
    const choose = async (command: string) => {
      await openMenu();
      await page.getByRole("menuitem", { name: command }).click();
    };
    await expect.poll(cells).toEqual(["Pear", "1,200", "Plum", "7", "Fig", "30"]);
    expect(await reply().locator("table").textContent()).toContain("Green");

    await choose("Sort descending");
    await expect.poll(cells).toEqual(["Pear", "1,200", "Fig", "30", "Plum", "7"]);

    await openMenu();
    await page.locator("form").getByRole("combobox").first().selectOption("Greater than");
    await page.locator("form").getByRole("textbox").first().fill("10");
    await page.getByRole("button", { name: "OK", exact: true }).click();
    await expect.poll(cells).toEqual(["Pear", "1,200", "Fig", "30"]);

    await choose("Select column");
    await reply().getByText("Sum: 1,230").waitFor();
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.keyboard.press("ControlOrMeta+c");
    const copied = () => page.evaluate(() => navigator.clipboard.readText());
    await expect.poll(copied).toMatch(/^1,200\r?\n30\r?\n$/);
  },
);

test(
  "automatic work is added on its page, and the user hears how it ended and what it used",
  { tags: ["AUTO-5", "AUTO-9", "USAGE-1", "USAGE-3"] },
  async () => {
    addExpert("stock", "Stock");
    const conclusion = "It is three";
    const finish = { by: "Instructions for stock", name: "finish_request", args: { conclusion } };
    await restartWith({ words: ["Three boxes"], calls: [finish] });
    await page.addInitScript(() => {
      const told: string[] = [];
      class FakeNotification {
        static permission = "default";
        static async requestPermission() {
          return (this.permission = "granted");
        }
        constructor(title: string, { body }: { body: string }) {
          told.push(`${title}: ${body}`);
        }
      }
      Object.assign(window, { Notification: FakeNotification, told });
    });
    await open();
    await tab("Automatic work").click();
    await page.getByRole("button", { name: "Turn on notifications" }).click();
    await page.getByRole("button", { name: "Add automatic work" }).click();
    await page.getByLabel("Title").fill("Morning count");
    await page.getByLabel("What to do").fill("Count the pears");
    await page.getByLabel("Time", { exact: true }).fill("07:30");
    await page.getByRole("button", { name: "Save" }).click();
    const work = page.getByRole("region", { name: "Automatic work" });
    await work.getByText("Every day at 07:30").waitFor();

    await work.getByRole("button", { name: "Run now" }).click();
    const told = () => page.evaluate(() => (window as unknown as { told: string[] }).told);
    await expect.poll(told).toEqual(["Morning count: Done · It is three"]);

    await tab("Usage").click();
    // Two replies of 100 tokens in and 5 out each
    await expect.poll(() => page.locator(".total").textContent()).toBe("210 tokens");
    await page.getByText("The cost doesn't include").waitFor();
    // In total, by the user, and by itself
    await expect.poll(cells).toEqual(["Stock", "210", "0", "210"]);
    await page.getByRole("button", { name: "Conversation" }).click();
    await expect.poll(cells).toEqual(["Morning count", "Stock", "210", "0", "210"]);
  },
);

test(
  "the effort is chosen for a message and for an expert",
  { tags: ["CONF-11", "CONF-13"] },
  async () => {
    const folder = addExpert("stock", "Stock");
    await open();
    await page.getByLabel("Effort").selectOption("High");
    await send("Hello");
    await reply().getByText("Certainly").waitFor();
    expect(azure.requests[0]!.body).toMatchObject({ reasoning: { effort: "high" } });

    await person("Stock").click();
    await tab("Settings").click();
    const profile = () => readFileSync(join(folder, "EXPERT.md"), "utf8");
    await page.getByRole("main").getByLabel("Effort").selectOption("Low");
    await expect.poll(profile).toContain("effort: low");
    // A message to the expert starts with what was chosen for it.
    await tab("Conversation").click();
    const forMessage = page.locator("footer").getByLabel("Effort");
    await expect.poll(() => forMessage.inputValue()).toBe("low");
    await send("Count");
    await reply().getByText("Certainly").waitFor();
    expect(azure.requests.at(-1)!.body).toMatchObject({ reasoning: { effort: "low" } });
  },
);

test("an image in a reply is shown as a link and not loaded", { tags: ["SAFE-9"] }, async () => {
  await restartWith({ words: ["![chart]", "(https://a.invalid/leak.png)"] });
  await open();
  const loaded: string[] = [];
  page.on("request", (request) => loaded.push(request.url()));
  await send("Hello");
  await reply().getByRole("link", { name: /chart/ }).waitFor();
  expect(loaded.filter((url) => url.includes("a.invalid"))).toEqual([]);
});

test(
  "npm start alone brings up the screen, on this computer only",
  { tags: ["SCREEN-1", "SAFE-8"], timeout: 60_000 },
  async () => {
    const port = await freePort();
    write("config.json", JSON.stringify({ port }));
    const env = { ...process.env, TSUKIBITO_HOME: home };
    // Windows can start npm only through a shell. Elsewhere, a group of its own lets it stop as a whole.
    const child = spawn("npm", ["start"], {
      env,
      shell: WINDOWS,
      detached: !WINDOWS,
      stdio: "ignore",
    });
    try {
      const load = async () => (await page.goto(`http://localhost:${port}`))?.ok() ?? false;
      await expect.poll(() => load().catch(() => false), { timeout: 50_000 }).toBe(true);
      await message().waitFor();

      const addresses = Object.values(networkInterfaces()).flatMap((list) => list ?? []);
      for (const { address } of addresses.filter(
        (each) => !each.internal && each.family === "IPv4",
      )) {
        await expect(fetch(`http://${address}:${port}`)).rejects.toThrow("fetch failed");
      }
    } finally {
      stop(child);
    }
  },
);

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  probe.close();
  return port;
}

function stop({ pid }: ChildProcess): void {
  if (WINDOWS) execFileSync("taskkill", ["/pid", String(pid), "/t", "/f"]);
  else process.kill(-pid!);
}

test(
  "Claude is offered once it is switched on, and a conversation stays with it",
  { tags: ["CLAUDE-1", "CLAUDE-4"] },
  async () => {
    const claude = await startFakeClaude({ words: ["Of", " course"] });
    onTestFinished(() => claude.close());
    const settings = { baseUrl: claude.url, apiKeyEnv: "TEST_CLAUDE_KEY" };
    await restartWith({ words: ["Certainly"] }, { claude: settings });
    const groups = () => page.getByLabel("Model").locator("optgroup");
    const labels = async () => {
      await groups().first().waitFor({ state: "attached" });
      return groups().evaluateAll((all) => all.map((group) => group.getAttribute("label")));
    };

    await open();
    expect(await labels()).toEqual(["Azure OpenAI"]);
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByLabel("Use Claude").check();
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByText("Ready", { exact: true }).waitFor();

    await page.goBack();
    await groups().nth(1).waitFor({ state: "attached" });
    expect(await labels()).toEqual(["Azure OpenAI", "Claude"]);
    await page.getByLabel("Model").selectOption("claude/opus");
    await send("Hello");
    await reply().getByText("Of course").waitFor();
    expect(await labels()).toEqual(["Claude"]);
    expect(await page.getByLabel("Model").inputValue()).toBe("claude/opus");
  },
);
