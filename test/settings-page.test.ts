import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { expect, test, vi } from "vitest";
import { configPath } from "../server/config.ts";
import { jsonSchema } from "../server/configFile.ts";
import { en } from "../shared/locales/en.ts";
import { ja } from "../shared/locales/ja.ts";
import { listSettings } from "../shared/settings.ts";
import { open, page, reply, send } from "./browser.ts";
import { azure, home, post, restartWith } from "./harness.ts";
import { PATIENCE_MS } from "./patience.ts";

// The settings on the screen: the page and the editor for the file.

const button = (name: string) => page.getByRole("button", { name, exact: true });
const setting = (name: string) => page.getByRole("region", { name, exact: true });
const readText = () => readFileSync(configPath(home), "utf8");
const writeText = (text: string) => writeFileSync(configPath(home), text);
// Of the text in the editor
const IS_MAC = process.platform === "darwin";
const START = IS_MAC ? "Meta+ArrowUp" : "Control+Home";
const END = IS_MAC ? "Meta+ArrowDown" : "Control+End";
/** The user comes back to the window from another program. */
const comeBack = () => page.evaluate(() => dispatchEvent(new Event("focus")));

const openSettings = async () => {
  await open();
  // Without a model, "Open settings" also stands above the conversation, once the app has said so.
  await page.getByRole("link", { name: "Settings", exact: true }).click();
};

const view = (name: string) =>
  page.getByRole("navigation", { name: "Ways to edit" }).getByRole("link", { name });
const editor = () => page.getByRole("textbox", { name: "Editor content" });
/** The lines that the editor shows. It writes spaces in another way. */
const lines = async () =>
  (await page.locator(".view-line").allInnerTexts()).map((line) => line.replaceAll("\u00a0", " "));
const status = () => page.getByRole("status");

test("every setting is explained, found, marked when changed, and reset", { tags: ["CONF-19"] }, async () => {
  await openSettings();
  const names = () => page.locator(".setting code:first-of-type").allTextContents();
  /** What is about one look of diagrams stands together */
  const placeOf = (key: string) => key.replace(/^(diagramsForWork|diagramsToShow)\..*/, "$1");
  const keys = [...new Set(listSettings(jsonSchema()).map(({ key }) => placeOf(key)))];
  await setting("Port").waitFor();
  // The page asks the app for the permissions, so that part comes later.
  await expect.poll(() => page.locator(".setting .title code").allTextContents()).toEqual(keys);
  for (const [key, { title }] of Object.entries(en.settings.items)) {
    if (placeOf(key) === key) await setting(title).waitFor();
  }

  const effort = setting("Effort");
  expect(await effort.getByRole("button", { name: "Reset" }).count()).toBe(0);
  await effort.getByRole("combobox").selectOption("high");
  await effort.getByText("Saved").waitFor();
  expect(JSON.parse(readText())).toMatchObject({ defaultEffort: "high" });
  await effort.getByRole("button", { name: "Reset" }).click();
  await effort.getByRole("button", { name: "Reset" }).waitFor({ state: "detached" });
  expect(await effort.getByRole("combobox").inputValue()).toBe("");
  expect(readText()).not.toContain("defaultEffort");

  await page.getByRole("searchbox").fill("api VARIABLE");
  await expect.poll(names).toEqual(["azure.apiKeyEnv", "claude.apiKeyEnv"]);
  await page.getByRole("searchbox").fill("no such thing");
  await page.getByText("No setting matches.").waitFor();
  await page.getByRole("searchbox").fill("");
  await page.getByRole("navigation", { name: "Parts of the settings" }).getByText("App", { exact: true }).click();
  await expect.poll(() => setting("Port").boundingBox()).toMatchObject({ y: expect.any(Number) });
});

test("each kind of setting is saved as it is entered, or refused with the reason", { tags: ["CONF-7", "CONF-2"] }, async () => {
  const models = [{ id: "gpt-5", efforts: ["low", "high"] }];
  await restartWith({ words: ["Certainly"] }, { azure: { baseUrl: "https://a.invalid", models } });
  await openSettings();
  const saved = () => JSON.parse(readText());

  await setting("Models").getByRole("textbox").fill("gpt-5 = first\n\no3");
  await setting("Port").getByRole("spinbutton").fill("5000");
  await setting("Port").getByRole("spinbutton").press("Enter");
  await expect.poll(saved).toMatchObject({
    azure: { models: [{ id: "gpt-5", deployment: "first", efforts: ["low", "high"] }, { id: "o3" }] },
    port: 5000,
  });
  await setting("API").getByRole("combobox").selectOption("completions");
  await expect.poll(saved).toMatchObject({ azure: { wireApi: "completions" } });
  await setting("Model for new conversations").getByRole("combobox").selectOption("azure/o3");
  await expect.poll(saved).toMatchObject({ defaultModel: "azure/o3" });

  const endpoint = setting("Endpoint").getByRole("textbox");
  await endpoint.fill("not a URL");
  await endpoint.press("Enter");
  await setting("Endpoint").getByRole("alert").getByText("azure.baseUrl").waitFor();
  expect(await endpoint.inputValue()).toBe("not a URL");
  expect(saved()).toMatchObject({ azure: { baseUrl: "https://a.invalid" } });
});

test("the size of the text and the fonts change everything at once", { tags: ["SCREEN-15"] }, async () => {
  await open();
  await send("Anything new?");
  await reply().waitFor();
  const look = (selector: string) =>
    page.locator(selector).first().evaluate((element) => {
      const { fontSize, fontFamily } = getComputedStyle(element);
      const { height } = element.getBoundingClientRect();
      return { fontSize, font: fontFamily.split(",")[0], height: Math.round(height) };
    });
  const tableRow = async () => {
    await page.getByRole("link", { name: "tsukibito", exact: true }).click();
    await page.getByRole("link", { name: "All requests" }).click();
    await page.getByRole("gridcell").first().waitFor();
    return look("[role=gridcell]");
  };
  expect(await tableRow()).toEqual({ fontSize: "14px", font: '"IBM Plex Sans JP"', height: 28 });

  await page.getByRole("link", { name: "Settings" }).click();
  const size = setting("Size of the text").getByRole("combobox");
  await size.focus();
  expect(await look(":focus")).toMatchObject({ fontSize: "14px", height: 28 });
  const place = (await size.boundingBox())!.y;
  await size.selectOption("20 px");
  await expect.poll(() => look(":focus")).toMatchObject({ fontSize: "20px", height: 40 });
  // What is above it grows, too.
  expect(Math.abs((await size.boundingBox())!.y - place)).toBeLessThan(2);
  await size.selectOption("15 px");
  await expect.poll(() => look(":focus")).toMatchObject({ fontSize: "15px", height: 30 });

  await setting("Font").getByRole("combobox").fill("serif");
  await setting("Font").getByRole("combobox").press("Enter");
  await expect.poll(() => look("body")).toMatchObject({ font: "serif" });
  expect(await tableRow()).toEqual({ fontSize: "15px", font: "serif", height: 30 });

  await page.getByRole("link", { name: "Settings" }).click();
  await view("JSON").click();
  const code = () => look(".view-line");
  await expect.poll(code).toMatchObject({ fontSize: "15px", font: '"IBM Plex Mono"' });
  const appearance = { fontSize: 18, codeFontFamily: "monospace" };
  writeText(JSON.stringify({ ...JSON.parse(readText()), appearance }));
  await comeBack();
  await expect.poll(code).toMatchObject({ fontSize: "18px", font: "monospace" });
  expect(await look("body")).toMatchObject({ fontSize: "18px", font: '"IBM Plex Sans JP"' });
});

test("the user chooses the keys of the shortcuts", { tags: ["SCREEN-26"] }, async () => {
  await openSettings();
  const list = page.getByRole("navigation", { name: "tsukibito and the experts" });
  const toggle = page.getByRole("button", { name: "Menu", exact: true });
  const [own, other] = [setting("List on the left"), setting("Pane on the right")];
  const choose = (part = own) => part.getByRole("button", { name: /^Choose the keys/ });
  const mod = IS_MAC ? "⌘" : "Ctrl+";
  await expect.poll(() => choose().innerText()).toBe(`${mod}B`);

  // What copies, what the pane has, and a key alone are refused. None of them does anything.
  await choose().click();
  const press = own.getByRole("button", { name: "Press the keys" });
  for (const [keys, reason] of [
    ["c", "press one more key"],
    ["ControlOrMeta+c", "already does something else"],
    ["ControlOrMeta+1", "already does something else"],
    ["ControlOrMeta+.", 'belongs to "Pane on the right"'],
    ["ControlOrMeta+d", 'belongs to "Changes of an expert"'],
  ] as const) {
    await press.press(keys);
    await own.getByRole("alert").getByText(reason).waitFor();
  }
  await press.press("Escape");
  await expect.poll(() => choose().innerText()).toBe(`${mod}B`);
  expect(await setting("Port").isVisible()).toBe(true);

  await choose().click();
  await press.press("ControlOrMeta+Shift+P");
  await own.getByText("Saved").waitFor();
  expect(JSON.parse(readText()).shortcuts).toEqual({ list: "Mod+Shift+P" });
  expect(await choose().innerText()).toBe(IS_MAC ? "⇧⌘P" : "Ctrl+Shift+P");
  expect(await toggle.getAttribute("title")).toContain(await choose().innerText());
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await list.waitFor({ state: "hidden" });
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await list.waitFor();

  // The old keys are free for the other one. Then nothing is left for the first one but no keys.
  await choose(other).click();
  await other.getByRole("button", { name: "Press the keys" }).press("ControlOrMeta+b");
  await expect.poll(() => choose(other).innerText()).toBe(`${mod}B`);
  await own.getByRole("button", { name: /^Take the keys/ }).click();
  await expect.poll(() => choose().innerText()).toBe("No keys");
  expect(JSON.parse(readText()).shortcuts).toEqual({ list: "", pane: "Mod+B" });
  expect(await toggle.getAttribute("title")).toBe("Menu");
  await other.getByRole("button", { name: "Reset" }).click();
  await expect.poll(() => choose(other).innerText()).toBe(`${mod}.`);
});

test("a font that isn't on this computer is named and not suggested", { tags: ["SCREEN-16"] }, async () => {
  await openSettings();
  const font = setting("Font for code");
  await font.getByRole("combobox").fill('"No Such Font", monospace');
  await font.getByRole("combobox").press("Enter");
  await font.getByText("Not on this computer: No Such Font.").waitFor();
  const suggested = await font.locator("option").evaluateAll((all) => all.map((e) => e.getAttribute("value")));
  // Each system brings one that the others don't have.
  const { platform } = process;
  expect(suggested.includes("Menlo")).toBe(platform === "darwin");
  expect(suggested.includes("Consolas")).toBe(platform === "win32");

  await font.getByRole("combobox").fill("monospace");
  await font.getByRole("combobox").press("Enter");
  await font.getByText("Not on this computer").waitFor({ state: "detached" });
});

test("the settings name the shared experts and say how up to date they are", { tags: ["SHARE-1", "SHARE-4"] }, async () => {
  const remote = join(home, "remote");
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Kim", "-c", "user.email=kim@example.com", ...args], { cwd: remote });
  mkdirSync(join(remote, "stock"), { recursive: true });
  writeFileSync(join(remote, "stock", "EXPERT.md"), "---\nname: Stock keeper\ndescription: Counts\n---\nCount.\n");
  git("init", "--quiet");
  git("add", "--all");
  git("commit", "--quiet", "-m", "Share");

  await openSettings();
  const repository = setting("Repository with shared experts");
  await repository.getByRole("textbox").fill(remote);
  await repository.getByRole("textbox").press("Enter");
  // A time, or a date if the day has ended since
  await repository.getByText(/^1 expert, up to date as of [\d:/]+\.$/).waitFor();
  const roster = page.getByRole("navigation", { name: "tsukibito and the experts" });
  await roster.getByRole("heading", { name: "Shared experts" }).waitFor();
  await roster.getByRole("link", { name: "Stock keeper" }).waitFor();

  renameSync(remote, `${remote}.gone`);
  await repository.getByRole("button", { name: "Update now" }).click();
  await repository.getByRole("alert").getByText("Git could not do this").waitFor();
  await repository.getByText(/up to date as of/).waitFor();
  await roster.getByRole("link", { name: "Stock keeper" }).waitFor();
});

test("the settings show the repository that the build names", { tags: ["SHARE-11"] }, async () => {
  const remote = join(home, "remote");
  vi.stubEnv("TSUKIBITO_EXPERTS", remote);
  await openSettings();
  const repository = setting("Repository with shared experts");
  await repository.getByRole("alert").getByText("Git could not do this").waitFor();
  expect(await repository.getByRole("textbox").inputValue()).toBe("");
  expect(await repository.getByRole("textbox").getAttribute("placeholder")).toBe(remote);
});

test("the file is edited with completion and checks", { tags: ["CONF-20", "CONF-21"] }, async () => {
  await restartWith({ words: ["Certainly"] });
  writeText(`{\n  // Mine\n  "azure": {\n    "baseUrl": "${azure.url}",\n    "models": [{ "id": "gpt-5" }]\n  }\n}\n`);
  await openSettings();
  await view("JSON").click();
  const vsCode = page.getByRole("link", { name: "Open in VS Code" });
  expect(await vsCode.getAttribute("href")).toMatch(/^vscode:\/\/file\/.*\/config\.json$/);
  expect(await button("Save").isDisabled()).toBe(true);

  // What a mistake is, and where
  const before = readText();
  await editor().focus();
  await page.keyboard.press(START);
  await page.keyboard.press("End");
  await page.keyboard.type('\n"prot": 1,');
  await status().getByText("Line 2: Property prot is not allowed.").waitFor();
  await button("Save").click();
  await page.getByRole("alert").getByText("config.json:2").waitFor();
  expect(readText()).toBe(before);
  await editor().focus();
  await page.keyboard.press("ControlOrMeta+Shift+K");
  await expect.poll(() => button("Save").isDisabled()).toBe(true);

  // Now that it has found a mistake, it knows the names too.
  await page.keyboard.press(END);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("End");
  await page.keyboard.type(',\n"instr');
  // On Windows, Monaco gives what is in this list another role.
  await page.getByRole("listbox", { name: "Suggest" }).getByLabel(/^instructions/).click();
  await expect.poll(async () => (await lines()).join("\n")).toContain('"instructions": ""');
  await page.keyboard.type("Always rhyme.");
  await status().getByText("Not saved yet").waitFor();
  await page.keyboard.press("ControlOrMeta+s");
  await status().getByText("Saved", { exact: true }).waitFor();
  expect(readText()).toContain("// Mine");
  expect(readText()).toContain('"instructions": "Always rhyme."');

  await page.goBack();
  await page.goBack();
  await send("Hello");
  await reply().getByText("Certainly").waitFor();
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("Always rhyme.");
});

test("the editor opens at a setting and explains it in the user's language", { tags: ["CONF-21"] }, async () => {
  const prices = { "gpt-5": { input: 1, cached: 0, output: 2 } };
  await restartWith({ words: ["Certainly"] }, { language: "ja", copilot: {}, prices });
  let loaded = false;
  await page.route(/jsonMode/, async (route) => {
    await sleep(1500);
    loaded = true;
    await route.continue();
  });
  await open();
  const { items, editJson } = ja.settings;
  await page.getByRole("link", { name: ja.sidebar.settings }).click();
  await setting(items.prices.title).getByRole("link", { name: editJson }).click();
  const name = page.locator(".view-line", { hasText: '"prices"' }).getByText('"prices"');
  await name.waitFor();
  // The explanations are there from the start, also when they load slowly.
  expect(loaded).toBe(true);
  // The text gets its colors a moment later. That ends the explanation until the mouse moves again.
  let x = 5;
  await vi.waitFor(async () => {
    await name.hover({ position: { x: x++, y: 9 } });
    await page.getByRole("tooltip").getByText(items.prices.title).waitFor({ timeout: 1500 });
  }, PATIENCE_MS);
  // The editor itself speaks the language too.
  await page.keyboard.press("F1");
  await expect.poll(() => page.locator(".quick-input-widget").innerText()).toMatch(/\p{Script=Han}/u);
});

test("names are completed also when the settings are read again meanwhile", { tags: ["CONF-21"] }, async () => {
  type Held = { held?: (() => void)[] };
  // What the editor asks its worker is on its way for as long as the test wants.
  await page.addInitScript(() => {
    const state = window as unknown as Held;
    const { postMessage } = Worker.prototype;
    Worker.prototype.postMessage = function (this: Worker, ...given: [unknown]) {
      const post = () => postMessage.apply(this, given);
      const isHeld = state.held && (state.held.length > 0 || JSON.stringify(given).includes("doComplete"));
      if (isHeld) state.held!.push(post);
      else post();
    };
  });
  writeText('{\n"prot": 1,\n}');
  await openSettings();
  await view("JSON").click();
  // Now that it has found a mistake, it knows the names too.
  await status().getByText("Property prot is not allowed").waitFor();
  await editor().focus();
  await page.keyboard.press(END);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("End");
  await page.evaluate(() => Object.assign(window, { held: [] }));
  await page.keyboard.type('\n"instr');
  await expect.poll(() => page.evaluate(() => (window as unknown as Held).held!.length)).toBeGreaterThan(0);

  await page.route("**/api/settings", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), problem: null, waiting: true } });
  });
  await comeBack();
  await page.getByText(en.settings.waiting).waitFor();
  await page.evaluate(() => {
    const state = window as unknown as Held;
    const posts = state.held!;
    delete state.held;
    for (const post of posts) post();
  });
  await page.getByRole("listbox", { name: "Suggest" }).getByLabel(/^instructions/).waitFor();
});

test("what isn't saved stays while the file changes elsewhere", { tags: ["CONF-20", "CONF-22"] }, async () => {
  writeText('{ "instructions": "First" }');
  await openSettings();
  await view("JSON").click();
  await expect.poll(lines).toEqual(['{ "instructions": "First" }']);
  writeText('{ "instructions": "Second" }');
  await comeBack();
  await expect.poll(lines).toEqual(['{ "instructions": "Second" }']);

  await editor().focus();
  await page.keyboard.press(START);
  await page.keyboard.type("// Mine\n");
  await view("Page").click();
  await view("JSON").click();
  await expect.poll(lines).toEqual(["// Mine", '{ "instructions": "Second" }']);

  const elsewhere = '{ "instructions": "Third" }';
  writeText(elsewhere);
  await comeBack();
  await button("Save").click();
  await page.getByRole("alert").getByText("changed").waitFor();
  expect(await lines()).toEqual(["// Mine", '{ "instructions": "Second" }']);
  expect(readText()).toBe(elsewhere);
  await button("Load the file again").click();
  await expect.poll(lines).toEqual([elsewhere]);
});

test("what is typed just when the file has been read again stays", { tags: ["CONF-22"] }, async () => {
  await holdReact();
  writeText("{}");
  await openSettings();
  await view("JSON").click();
  await expect.poll(lines).toEqual(["{}"]);
  await editor().focus();
  await page.keyboard.press(START);
  // Only the answer about the file arrives.
  await page.route("**/api/settings", () => {});
  await page.route("**/api/chats*", () => {});
  await page.evaluate(() => Object.assign(window, { holds: true }));
  await comeBack();
  await expect.poll(() => page.evaluate(() => (window as unknown as Held).held)).toBe(true);
  await page.keyboard.type("// Mine\n");
  await page.evaluate(() => (window as unknown as Held).goOn());
  await expect.poll(lines).toEqual(["// Mine", "{}"]);
});

type Held = { holds: boolean; held: boolean; goOn: () => void };

/**
 * Stops React after the next change of the page, once `holds` is set, and before the effects of that
 * change. A slow computer handles keys in between.
 */
async function holdReact(): Promise<void> {
  await page.addInitScript(() => {
    const state = window as unknown as Held;
    const waiting: (() => void)[] = [];
    const { postMessage } = MessagePort.prototype;
    // React goes on in a new task by sending itself a message.
    MessagePort.prototype.postMessage = function (this: MessagePort, ...given: [unknown]) {
      const post = () => postMessage.apply(this, given);
      if (state.held) waiting.push(post);
      else post();
    };
    state.goOn = () => {
      state.holds = state.held = false;
      for (const post of waiting.splice(0)) post();
    };
    const onCommitFiberRoot = () => {
      if (!state.holds) return;
      state.held = true;
      // It begins a new task when it has taken longer than 5 ms.
      const end = performance.now() + 10;
      while (performance.now() < end);
    };
    const hook = { supportsFiber: true, inject: () => 1, checkDCE() {}, onCommitFiberRoot };
    Object.assign(window, { __REACT_DEVTOOLS_GLOBAL_HOOK__: hook });
  });
}

test("the settings say when the app doesn't run with them", { tags: ["CONF-8", "CONF-20"] }, async () => {
  const goesOn = Promise.withResolvers<void>();
  await restartWith({ words: ["a ", "b "], until: goesOn.promise });
  await open();
  await send("A long story");
  await reply().waitFor();
  await page.getByRole("link", { name: "Settings" }).click();
  await setting("Effort").getByRole("combobox").selectOption("high");
  const waiting = page.getByText(en.settings.waiting);
  await waiting.waitFor();
  goesOn.resolve();
  await waiting.waitFor({ state: "detached" });

  const good = readText();
  writeText(good.replace('"high"', '"huge"'));
  await comeBack();
  const mistake = page.getByRole("alert");
  await mistake.getByText(/config\.json:\d+ defaultEffort: /).waitFor();
  await mistake.getByText(en.settings.mistake).waitFor();
  expect(await setting("Effort").getByRole("combobox").inputValue()).toBe("high");
  writeText(good);
  await comeBack();
  await mistake.waitFor({ state: "detached" });
});

test("what an answer says is up to the user is one click away", { tags: ["SCREEN-30"] }, async () => {
  const project = (await (await post("/api/projects", { name: "Move the stock" })).json()).id as string;
  const pages = `[the servers](#settings/tools), [its repositories](#project/${project}/settings), [the port](#settings/port)`;
  await restartWith({ words: [`Sign in [here](#settings/copilot). There are also ${pages} and [the cockpit](#cockpit).`] });
  await open();
  await send("What do I have to do?");
  const link = (name: string) => reply().getByRole("link", { name, exact: true });
  const distance = (part: string) =>
    page.locator(`[data-group="${part}"]`).evaluate((section) => {
      const scroller = section.closest("main")!;
      const isAtEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
      return isAtEnd ? 0 : Math.abs(section.getBoundingClientRect().top - scroller.getBoundingClientRect().top);
    });

  await link("here").click();
  await page.getByRole("heading", { name: "GitHub Copilot" }).waitFor();
  await expect.poll(() => distance("copilot")).toBeLessThan(80);
  await page.goBack();
  await link("the port").click();
  await expect.poll(() => setting("Port").isVisible()).toBe(true);
  await page.goBack();
  await link("its repositories").click();
  await page.getByRole("heading", { name: "Move the stock" }).waitFor();
  expect(page.url()).toContain(`#project/${project}/settings`);
  await page.goBack();
  await reply().getByText("the cockpit").waitFor();
  expect(await link("the cockpit").count()).toBe(0);
  expect(page.context().pages()).toHaveLength(1);

  // Each part that the model can name is there.
  const { instructions } = azure.requests[0]!.body as unknown as { instructions: string };
  const [, named] = /Also (.*?) in place of models/.exec(instructions)!;
  const parts = named!.replace(/ \(.*?\)/g, "").split(/, | or /);
  expect(parts).toHaveLength(11);
  for (const part of ["models", ...parts]) {
    await page.evaluate((part) => (location.hash = `#settings/${part}`), part);
    await expect.poll(() => distance(part), { message: part }).toBeLessThan(80);
  }
});
