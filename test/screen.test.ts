import { type ChildProcess, spawnSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { japaneseGridWords } from "@ex-grid/core";
import { expect, onTestFinished, test } from "vitest";
import { ja } from "../shared/locales/ja.ts";
import {
  belowView,
  card,
  cells,
  clickPart,
  message,
  open,
  page,
  paste,
  person,
  posts,
  readyToSend,
  reply,
  send,
  tab,
  talkTo,
  watchHeading,
  watchNotifications,
} from "./browser.ts";
import { startFakeClaude } from "./fake-claude.ts";
import { addExpert, write } from "./folders.ts";
import {
  azure,
  changeSetting,
  createChat,
  FIRST,
  freePort,
  home,
  post,
  restartWith,
  settle,
  watchUntil,
} from "./harness.ts";
import { JAPANESE_CONFIRMED, JAPANESE_TYPED } from "./multilingual.ts";

const WINDOWS = process.platform === "win32";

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

    // The browser drops files only where the page says so, and Excel adds a picture to its text.
    const leftToBrowser = await page.evaluate(() => {
      const options = { bubbles: true, cancelable: true };
      const cells = new DataTransfer();
      cells.setData("text/plain", "1\t2");
      cells.items.add(new File(["x"], "cells.png", { type: "image/png" }));
      const pasted = new ClipboardEvent("paste", { ...options, clipboardData: cells });
      return {
        drag: document.body.dispatchEvent(new DragEvent("dragover", options)),
        cells: document.querySelector("textarea")!.dispatchEvent(pasted),
      };
    });
    expect(leftToBrowser).toEqual({ drag: false, cells: true });
    expect(await page.locator(".composer .file").count()).toBe(3);
    await page.getByRole("button", { name: "Remove drop.txt" }).click();
    await expect.poll(() => page.locator(".composer .file").count()).toBe(2);
    await readyToSend();
    await message().press("Enter");
    await reply().getByText("Certainly").waitFor();
    const sent = JSON.stringify(azure.requests[0]!.body.input);
    for (const name of ["button", "paste"]) expect(sent).toContain(`in ${name}.txt`);
    expect(sent).not.toContain("drop.txt");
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
    await posts().waitFor();
    expect(existsSync(pears)).toBe(true);

    await person("Stock").click();
    await tab("Requests").click();
    // A time, or a date if the day has ended since
    const date = expect.stringMatching(/\d[:/]\d\d/);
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
        .getByRole("link")
        .last();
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

    // tsukibito has questions too, such as about a project.
    const project = (await (await post("/api/projects", { name: "Move" })).json()).id;
    const id = await createChat({ project });
    await post(`/api/chats/${id}/messages`, { text: "Read it", model: FIRST });
    await page.getByRole("main").getByText("1 thing needs your decision.").waitFor();
    await asked("tsukibito").click();
    await card().waitFor();
  },
);

test("the user reads what an expert has written down", { tags: ["KNOW-4", "SCREEN-28"] }, async () => {
  addExpert("stock", "Stock");
  await open();
  await talkTo("Stock");
  await tab("What it knows").click();
  const pane = page.getByRole("complementary");
  const link = (name: string) => page.getByRole("main").getByRole("link", { name, exact: true });
  await link("index").click();
  // Links between the files lead to the next one on the same page.
  await pane.getByRole("link", { name: "facts" }).click();
  await pane.getByText("Body of the facts about stock").waitFor();
  await page.keyboard.press("Escape");
  await pane.waitFor({ state: "detached" });

  // The name of the file opens it as well.
  await link("skills/count/SKILL.md").click();
  await pane.getByText("Body of the skill for stock").waitFor();
  // Whoever has selected a cell meanwhile
  await page.getByRole("grid").focus();
  await page.keyboard.press("Escape");
  await pane.waitFor({ state: "detached" });
});

test("the keyboard goes from the list to what it opens, and back", { tags: ["KNOW-4", "SCREEN-28"] }, async () => {
  addExpert("stock", "Stock");
  // All columns fit beside the text. Without one of them, the list would begin at its first cell.
  await page.setViewportSize({ width: 1800, height: 720 });
  await open();
  await talkTo("Stock");
  await tab("What it knows").click();
  const pane = page.getByRole("complementary");
  const link = page.getByRole("main").getByRole("link", { name: "count", exact: true });
  await clickPart(page.getByRole("gridcell", { name: "Procedure" }));
  await page.keyboard.press("ArrowLeft");
  for (const _ of ["once", "again"]) {
    await page.keyboard.press("Space");
    await link.and(page.locator(":focus")).waitFor();
    await page.keyboard.press("Enter");
    await pane.getByText("Body of the skill for stock").waitFor();
    await page.keyboard.press("Escape");
    await pane.waitFor({ state: "detached" });
  }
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
    tsukibito: ["Tasks", "All requests", "Automatic work", "Usage"],
    Stock: ["Requests", "Automatic work", "What it knows", "Settings"],
  };
  for (const [name, tabs] of Object.entries(views)) {
    expect(await person(name).isVisible()).toBe(false);
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    // A click beside the list only closes it.
    await page.mouse.click(350, 300);
    expect(await person(name).isVisible()).toBe(false);
    await page.getByRole("button", { name: "Menu", exact: true }).click();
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
    // It is saved when the user goes on.
    await page.getByRole("textbox", { name: "Instructions for every conv" }).fill("Always rhyme.");
    await page.getByRole("combobox", { name: "Language", exact: true }).selectOption("ja");
    await page.getByRole("link", { name: ja.manager }).click();
    await page.getByRole("textbox", { name: ja.composer.label }).fill("Hello");
    await page.getByRole("button", { name: ja.composer.send }).click();
    await reply().getByText("Certainly").waitFor();
    expect(JSON.stringify(azure.requests[0]!.body)).toContain("Always rhyme.");
  },
);

test("a table has its commands in the language of the user", { tags: ["SCREEN-5"] }, async () => {
  await restartWith({ words: ["| Fruit | Boxes |\n|---|---|\n| Pear | 1 |\n"] });
  await changeSetting("language", "ja");
  await open();
  await page.getByRole("textbox", { name: ja.composer.label }).fill("How many?");
  await page.getByRole("button", { name: ja.composer.send }).click();
  const menu = page.getByRole("button", { name: japaneseGridWords("column-menu") });
  await clickPart(menu.last());
  await page.getByRole("menuitem", { name: japaneseGridWords("sort-descending") }).waitFor();
});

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

test("lines of a chart can be hidden", { tags: ["CHART-7"] }, async () => {
  const csv = "month,boxes,bags\nJan,3,7\nFeb,5,9\n";
  const draw = { name: "draw_graph", args: { title: "Stock", csv } };
  await restartWith({ words: ["Certainly"], calls: [draw] });
  await open();
  await send("Draw");
  const figure = page.getByRole("figure");
  const bags = figure.locator("svg").getByRole("button", { name: "bags" });
  // The scale fits the lines that are shown.
  const top = figure.locator(".ex-chart-tick").getByText("10", { exact: true });
  await top.waitFor();
  await bags.click();
  await expect.poll(() => top.count()).toBe(0);
  await bags.click();
  await top.waitFor();
});

test("new text does not take back who scrolls up just then", { tags: ["SCREEN-8"] }, async () => {
  const lines = Array.from({ length: 100 }, (_, line) => `Line ${line}\n\n`);
  const goesOn = Promise.withResolvers<void>();
  const words = [lines.slice(0, 50).join(""), ...lines.slice(50)];
  await restartWith({ words, delayMs: 20, until: goesOn.promise });
  await open();
  await send("Count");
  await reply().getByText("Line 49").waitFor();
  const main = page.getByRole("main");
  // Scrolls between the arrival of new text and the moment when the screen follows it.
  const scrolled = await main.evaluateHandle((element) => {
    const { promise, resolve } = Promise.withResolvers<number>();
    const observer = new MutationObserver(() => {
      observer.disconnect();
      element.scrollTop -= 40;
      resolve(element.scrollTop);
    });
    observer.observe(element, { subtree: true, childList: true, characterData: true });
    return { promise };
  });
  goesOn.resolve();
  const start = await scrolled.evaluate(({ promise }) => promise);
  await reply().getByText("Line 99").waitFor();
  expect(await main.evaluate((element) => element.scrollTop)).toBe(start);
});

test("a reply does not move what the user has scrolled up to", { tags: ["SCREEN-8"] }, async () => {
  const words = Array.from({ length: 100 }, (_, line) => `Line ${line}\n\n`);
  await restartWith({ words, delayMs: 20 });
  await open();
  await send("Count");
  await reply().getByText("Line 30").waitFor();
  const position = () => page.getByRole("main").evaluate((e) => e.scrollTop);
  await page.getByRole("main").hover();
  const bottom = await position();
  await page.mouse.wheel(0, -100_000);
  // The scroll ends a little below the top if text arrives at the same moment, by its height.
  let top = bottom;
  const hasEnded = async () => {
    const before = top;
    top = await position();
    return top < bottom && top === before;
  };
  await expect.poll(hasEnded).toBe(true);
  await reply().getByText("Line 99").waitFor();
  expect(await position()).toBe(top);

  await send("Again");
  await expect.poll(belowView).toBeLessThan(2);
});

test("a long question is shown from its start", { tags: ["SCREEN-8"] }, async () => {
  addExpert("stock", "Stock");
  const path = join(home, "experts", "stock", "knowledge", "long.md");
  const long = Array.from({ length: 100 }, (_, line) => `Line ${line}`).join("\n");
  await restartWith({
    words: ["Done"],
    calls: [{ name: "create", args: { path, file_text: long } }],
  });
  await page.setViewportSize({ width: 1200, height: 360 });
  await open();
  await talkTo("Stock");
  const top = async () => (await card().getByRole("heading").boundingBox())!.y;
  const start = async () => {
    await card().waitFor();
    const main = (await page.getByRole("main").boundingBox())!.y;
    expect(await top()).toBeGreaterThan(main);
    expect(await belowView()).toBeGreaterThan(80);
  };
  await send("Write it down");
  await start();
  await page.reload();
  await start();
  // Whoever is at its end stays there. The file above it scrolls by itself.
  await card().getByRole("heading").hover();
  await page.mouse.wheel(0, 100_000);
  await expect.poll(belowView).toBeLessThan(2);
  await page.setViewportSize({ width: 1200, height: 340 });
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
    const openMenu = () => clickPart(reply().getByRole("button", { name: "Column menu" }).last());
    const choose = async (command: string) => {
      await openMenu();
      await page.getByRole("menuitem", { name: command }).click();
    };
    await expect.poll(cells).toEqual(["Pear", "1,200", "Plum", "7", "Fig", "30"]);
    expect(await reply().locator("table").textContent()).toContain("Green");

    await choose("Sort descending");
    await expect.poll(cells).toEqual(["Pear", "1,200", "Fig", "30", "Plum", "7"]);

    await openMenu();
    await page.locator("form").getByRole("combobox").first().selectOption("is greater than");
    await page.locator("form").getByRole("textbox").first().fill("10");
    await page.getByRole("button", { name: "OK", exact: true }).click();
    await expect.poll(cells).toEqual(["Pear", "1,200", "Fig", "30"]);

    await choose("Select column");
    await reply().getByText("Sum: 1,230").waitFor();
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.keyboard.press("ControlOrMeta+c");
    const { text } = await paste();
    expect(text).toBe("1,200\n30\n");
  },
);

test("selected cells hide nothing of a short table", { tags: ["SCREEN-7"] }, async () => {
  const words = "| Fruit | Boxes |\n|---|---|\n| Pear | 1,200 |\n| Plum | 7 |\n| Fig | 30 |\n";
  await restartWith({ words: [words] });
  await open();
  await send("How many?");
  const cells = reply().getByRole("gridcell");
  await expect.poll(() => cells.allTextContents()).toHaveLength(6);
  /** How many pixels of the cells are out of view. If there are any, scrollbars hide more. */
  const hidden = () =>
    reply()
      .locator(".ex-scroller")
      .evaluate((e) => [e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight]);

  await cells.last().click({ force: true });
  await reply().locator(".ex-focus").waitFor();
  expect(await hidden()).toEqual([0, 0]);

  await page.keyboard.press("Shift+ArrowUp");
  await reply().getByText("Sum: 37").waitFor();
  expect(await hidden()).toEqual([0, 0]);
});

test("copied cells look the same elsewhere", { tags: ["SCREEN-20"] }, async () => {
  const words = "| Name | Id | Part | Sum |\n|---|---|---|---|\n| Pear | 007 | 2.50% | $1,200 |\n| Fig | 008 | 1.16% | $30 |\n";
  await restartWith({ words: [words] });
  await open();
  await send("How much?");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const choose = (name: string, ...modifiers: ("Shift" | "ControlOrMeta")[]) =>
    clickPart(reply().getByRole("gridcell", { name }), { modifiers });
  const cells = async () => {
    const { html, text } = await paste();
    return { text, all: [...html.matchAll(/<t[dh]([^>]*)>([^<]*)/g)].map(([, look, shown]) => ({ look, shown })) };
  };
  await choose("Pear");
  await choose("$30", "Shift");
  await page.keyboard.press("ControlOrMeta+c");
  const { text, all } = await cells();
  expect(text).toBe("Pear\t007\t2.50%\t$1,200\nFig\t008\t1.16%\t$30\n");
  expect(all.map(({ shown }) => shown)).toEqual(["Pear", "007", "2.50%", "$1,200", "Fig", "008", "1.16%", "$30"]);
  for (const { look } of all) expect(look).toContain("border:1px solid");
  expect(all[6]!.look).toContain('x:num="0.0116"');

  // Cells apart from each other, with their headers
  await choose("007");
  await choose("$1,200", "ControlOrMeta");
  await page.keyboard.press("ControlOrMeta+Shift+c");
  await expect.poll(async () => (await cells()).text).toBe("Id\tSum\n007\t$1,200\n");
  await choose("Pear");
  await choose("Fig", "ControlOrMeta");
  await page.keyboard.press("ControlOrMeta+c");
  expect((await cells()).text).toBe("Pear\nFig\n");
});

test("code has the colours of its language and can be copied", { tags: ["SCREEN-17"] }, async () => {
  const commands = "git fetch origin &&\ngit push --force  # <b>";
  const block = (language: string) => `\`\`\`${language}\n${commands}\n\`\`\`\n\n`;
  await restartWith({ words: [block("sh"), block("no-such-language"), block("")] });
  await open();
  await send("How do I push?");
  const known = reply().locator("pre").first();
  const colourOf = (text: string) =>
    known.getByText(text, { exact: true }).first().evaluate((part) => getComputedStyle(part).color);
  await known.locator("span span").first().waitFor();
  const colours = await Promise.all(["git", "fetch", "&&", "# <b>"].map(colourOf));
  expect(new Set(colours).size).toBe(4);
  expect(await reply().locator("pre").allTextContents()).toEqual(Array(3).fill(commands));
  expect(await reply().locator("pre").last().locator("span").count()).toBe(0);

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await reply().getByRole("button", { name: "Copy the code" }).first().click();
  await reply().getByRole("button", { name: "Copied" }).waitFor();
  // Windows may give back other line breaks.
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.replaceAll("\r\n", "\n")).toBe(commands);
  await reply().getByRole("button", { name: "Copied" }).waitFor({ state: "detached" });
});

test("code has all of its colours on a slow computer, too", { tags: ["SCREEN-17"] }, async () => {
  const line = "std::vector<int> pears{1, 2};";
  await restartWith({ words: [`\`\`\`cpp\n${line}\n\`\`\``] });
  // Every look at the clock takes a second.
  await page.addInitScript(() => {
    const { now } = Date;
    let looks = 0;
    Date.now = () => now() + 1000 * looks++;
  });
  await open();
  await send("How do I count?");
  const code = reply().locator("pre");
  await code.locator("span span").first().waitFor();
  expect(await code.textContent()).toBe(line);
  expect(await code.locator("span span").count()).toBeGreaterThan(5);
});

test("a table waits for its font, and keeps its numbers readable", { tags: ["SCREEN-7"] }, async () => {
  const numbers = ["$98,765,432.10", "$12,345,678.90"];
  const row = `| ${numbers.join(" | ")} |\n`;
  await restartWith({ words: [`| a | b |\n|---|---|\n${row}`] });
  const textShown = Promise.withResolvers<void>();
  await page.route(/plex-sans.*woff2/, async (route) => {
    await textShown.promise;
    // What other languages need comes later.
    if (!route.request().url().includes("-latin-")) await setTimeout(500);
    await route.continue();
  });
  // Too narrow for the table, so that no column is wider than it has to be.
  await page.setViewportSize({ width: 320, height: 700 });
  await open();
  await send("How much?");
  await reply().getByText(numbers[0]!).waitFor();
  textShown.resolve();
  await page.evaluate(() => document.fonts.ready);
  const menu = reply().getByRole("button", { name: "Column menu", includeHidden: true }).first();
  await menu.waitFor({ state: "attached" });
  const first = await menu.elementHandle();
  // The grid begins anew, or shows #####, a moment after it notices more of the font.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  expect(await first!.evaluate((button) => button.isConnected)).toBe(true);
  expect(await cells()).toEqual(numbers);
});

test(
  "automatic work is added on its page, and the user hears how it ended and what it used",
  { tags: ["AUTO-5", "AUTO-9", "REQ-5", "USAGE-1", "USAGE-3"] },
  async () => {
    addExpert("stock", "Stock");
    const conclusion = "It is three";
    const finish = { by: "Instructions for stock", name: "finish_request", args: { conclusion } };
    await restartWith({ words: ["Three boxes"], calls: [finish] });
    const used = {
      model: "gpt-5",
      provider: "azure",
      input: 1000,
      cached: 0,
      output: 5,
      credits: 0,
    };
    const older = { day: "2026-01-05", chatId: "a", expert: null, automatic: false, ...used };
    write("usage/2026-01.json", JSON.stringify([older]));
    const { told, clickLast } = await watchNotifications();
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
    await expect.poll(told).toEqual(["Morning count: Done · It is three"]);

    await tab("Usage").click();
    // Two replies of 100 tokens in and 5 out each
    await expect.poll(() => page.locator(".total").textContent()).toBe("210 tokens");
    await page.getByText("The cost doesn't include").waitFor();
    // In total, by the user, and by itself
    await expect.poll(cells).toEqual(["Stock", "210", "0", "210"]);
    await page.getByRole("button", { name: "Conversation" }).click();
    await expect.poll(cells).toEqual(["Morning count", "Stock", "210", "0", "210"]);
    await page.getByRole("button", { name: "Model", exact: true }).click();
    await expect.poll(cells).toEqual(["gpt-5", "210", "0", "210"]);
    await page.getByRole("button", { name: "Day", exact: true }).click();
    const today = expect.stringMatching(/^\d{4}-\d\d-\d\d$/);
    await expect.poll(cells).toEqual([today, "210", "0", "210"]);
    await page.getByLabel("Month").selectOption("January 2026");
    await expect.poll(cells).toEqual(["2026-01-05", "1,005", "1,005", "0"]);

    // The start page names it too, until the user has seen it.
    await talkTo("tsukibito");
    const ended = page.getByRole("main").getByRole("listitem").filter({ hasText: "It is three" });
    await ended.waitFor();
    // A click on the notification leads to what it is about.
    await clickLast();
    await page.getByText("Started by itself: Every day at 07:30").waitFor();
    await reply().getByText("Three boxes").waitFor();
    await talkTo("tsukibito");
    await expect.poll(() => ended.count()).toBe(0);
  },
);

test("tokens are rough where they give an idea, and exact where the user looks them up", { tags: ["USAGE-6"] }, async () => {
  await restartWith({ words: ["Noted."], tokens: 28_231 });
  const project = (await (await post("/api/projects", { name: "Move" })).json()).id;
  const id = await createChat({ project });
  await post(`/api/chats/${id}/messages`, { text: "Please", model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.length === 2);
  await settle();

  await open();
  await page.goto(`${page.url().split("#")[0]}#${id}`);
  const below = page.locator(".usage");
  await below.getByText("28K tokens").waitFor();
  expect(await below.getAttribute("title")).toBe("28,231 sent (80 at the cached rate), 5 received");
  await page.getByRole("link", { name: "Usage this month 28K tokens" }).waitFor();
  await page.locator(".load").getByRole("link", { name: "28K tokens this month" }).waitFor();
  await page.locator(".stage > header").getByRole("link", { name: "Settings" }).click();
  await page.getByText("Its conversations took 28K tokens of 28K tokens in this month.").waitFor();

  await page.getByRole("link", { name: "Usage this month" }).click();
  await expect.poll(() => page.locator(".total").textContent()).toBe("28,236 tokens");
  await expect.poll(cells).toEqual(["tsukibito", "28,236", "28,236", "0"]);
  const bar = page.getByRole("group", { name: "Tokens by expert" }).locator(".bar");
  expect(await bar.locator(".track").textContent()).toBe("28K tokens");
  await bar.hover();
  await bar.getByText("28,236 tokens You").waitFor();
});

test("pointing at a reply shows what that one has used, if the user wants to see it", { tags: ["USAGE-7"] }, async () => {
  addExpert("stock", "Stock");
  const ask = { name: "ask_expert", args: { expert: "stock", title: "Count", message: "Count" } };
  await restartWith({ words: ["Certainly"], tokens: 28_231, calls: [ask] });
  await open();
  await send("Count the boxes");
  await posts().waitFor();
  await settle();
  await restartWith({ words: ["You're welcome"], tokens: 1_995 });
  await send("Thanks");
  const thanks = page.locator(".line", { hasText: "You're welcome" });
  await thanks.waitFor();
  await settle();
  const shown = page.locator(".spent .usage:visible");
  await thanks.hover();
  expect(await page.locator(".spent").count()).toBe(0);

  await changeSetting("appearance.replyUsage", true);
  await page.reload();
  // Each knows what it has used before the mouse comes.
  await expect.poll(() => page.locator(".spent .usage").count()).toBe(3);
  await page.mouse.move(0, 0);
  await expect.poll(() => shown.count()).toBe(0);
  const height = await page.locator(".messages > .column").evaluate((column) => column.scrollHeight);
  await thanks.hover();
  await expect.poll(() => shown.allTextContents()).toEqual(["2K tokens · first"]);
  // The mouse gets there without passing anything else.
  await shown.hover();
  expect(await shown.getAttribute("title")).toBe("1,995 sent (80 at the cached rate), 5 received");
  // tsukibito needed two requests to the model to ask Stock, and Stock one to answer.
  await posts().hover();
  await expect.poll(() => shown.allTextContents()).toEqual(["28K tokens · first"]);
  await page.locator(".line", { hasText: "Certainly" }).first().hover();
  await expect.poll(() => shown.allTextContents()).toEqual(["56K tokens · first"]);
  // The app has greeted the user without a model.
  await page.locator(".line", { hasText: "Nothing needs your decision" }).hover();
  await expect.poll(() => shown.count()).toBe(0);
  expect(await page.locator(".messages > .column").evaluate((column) => column.scrollHeight)).toBe(height);
});

test(
  "the effort is chosen for a message and for an expert",
  { tags: ["CONF-11", "CONF-13"] },
  async () => {
    addExpert("stock", "Stock");
    await open();
    await page.getByLabel("Effort").selectOption("High");
    await send("Hello");
    await reply().getByText("Certainly").waitFor();
    expect(azure.requests[0]!.body).toMatchObject({ reasoning: { effort: "high" } });

    await person("Stock").click();
    await tab("Settings").click();
    await page.getByRole("main").getByLabel("Effort").selectOption("Low");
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
    const answers = () => fetch(`http://localhost:${port}`).then(Boolean, () => false);
    await expect.poll(answers, { timeout: 10_000 }).toBe(false);
  },
);

test(
  "npm start says why it could not start",
  { tags: ["SCREEN-1", "CONF-6", "CONF-15"] },
  async () => {
    const start = async (settings: object) => {
      write("config.json", JSON.stringify(settings));
      const env = { ...process.env, TSUKIBITO_HOME: home };
      const child = spawn(process.execPath, ["server/main.ts"], { env });
      const [output, [code]] = await Promise.all([child.stderr.toArray(), once(child, "exit")]);
      expect(code).toBe(1);
      return Buffer.concat(output).toString();
    };
    const other = createServer().listen(0, "127.0.0.1");
    await once(other, "listening");
    const { port } = other.address() as AddressInfo;
    expect(await start({ port })).toMatch(/tsukibito could not start: .*EADDRINUSE/);
    other.close();

    const shop = { type: "http", url: "https://${env:NOT_SET}/" };
    expect(await start({ mcpServers: { shop } })).toContain("the environment variable NOT_SET");
  },
);

function stop({ pid }: ChildProcess): void {
  // taskkill fails when one of the processes ends by itself in the meantime.
  if (WINDOWS) spawnSync("taskkill", ["/pid", String(pid), "/t", "/f"]);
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
    await page.getByRole("switch", { name: "Use Claude" }).click();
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

test("a link works as soon as it is on the screen", { tags: ["SCREEN-31"] }, async () => {
  // It is pressed in the moment in which the app has drawn it.
  await page.addInitScript(() => {
    const press = () => {
      const link = document.querySelector<HTMLAnchorElement>('nav a[href="#settings"]');
      if (link) observer.disconnect();
      link?.click();
    };
    const observer = new MutationObserver(press);
    observer.observe(document, { childList: true, subtree: true });
  });
  await open();
  await page.getByRole("heading", { name: "Settings", exact: true }).waitFor();
});

test("a number opens an entry of the list", { tags: ["SCREEN-12"] }, async () => {
  for (const [id, name] of [["stock", "Stock"], ["sales", "Sales"]] as const) addExpert(id, name);
  await post("/api/projects", { name: "Move the stock" });
  await open();
  await person("Sales").waitFor();
  const numbers = page.locator("[data-number]");
  const named = () =>
    numbers.evaluateAll((all) => all.map((e) => `${e.getAttribute("data-number")} ${e.ariaLabel}`));

  // It works while typing, and types nothing.
  await message().press("ControlOrMeta+2");
  await page.getByRole("heading", { name: "Move the stock", exact: true }).waitFor();
  expect(await message().inputValue()).toBe("");

  await page.keyboard.down("ControlOrMeta");
  await expect.poll(named).toEqual(["1 tsukibito", "2 Move the stock", "3 Sales", "4 Stock"]);
  await page.keyboard.press("4");
  await page.locator(".stage").getByRole("heading", { name: "Stock" }).waitFor();
  // They stay for the next one. A number without an entry does nothing.
  expect(await numbers.count()).toBe(4);
  await page.keyboard.press("9");
  await page.keyboard.press("1");
  await page.getByText("Nothing needs your decision now.").waitFor();
  await page.keyboard.up("ControlOrMeta");
  await expect.poll(() => numbers.count()).toBe(0);

  // Keys such as those for copying show nothing, and neither does leaving the window.
  await page.keyboard.down("ControlOrMeta");
  await expect.poll(() => numbers.count()).toBe(4);
  await page.keyboard.press("c");
  expect(await numbers.count()).toBe(0);
  await page.keyboard.up("ControlOrMeta");
  await page.keyboard.down("ControlOrMeta");
  await expect.poll(() => numbers.count()).toBe(4);
  await page.evaluate(() => dispatchEvent(new Event("blur")));
  await expect.poll(() => numbers.count()).toBe(0);
  await page.keyboard.up("ControlOrMeta");

  // Some programs that press keys name only the character.
  await page.evaluate(() => {
    const isMac = /^Mac/.test(navigator.platform);
    const press = { key: "2", ctrlKey: !isMac, metaKey: isMac, bubbles: true };
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", press));
  });
  await page.getByRole("heading", { name: "Move the stock", exact: true }).waitFor();

  // Without the key, or with another one, a number is just a number.
  await message().fill("");
  await message().press("2");
  await page.keyboard.press("ControlOrMeta+Shift+3");
  expect(await message().inputValue()).toBe("2");
});

test("what isn't sent yet stays where it was typed", { tags: ["SCREEN-14"] }, async () => {
  addExpert("stock", "Stock");
  await open();
  await message().fill("Count the pears");
  const file = { name: "pears.txt", mimeType: "text/plain", buffer: Buffer.from("12") };
  await page.locator("input[type=file]").setInputFiles(file);
  await talkTo("Stock");
  expect(await message().inputValue()).toBe("");
  await message().fill("Count the apples");
  await talkTo("tsukibito");
  expect(await message().inputValue()).toBe("Count the pears");
  await page.getByText("pears.txt").waitFor();
  // Once it is sent, it is gone.
  await page.getByRole("button", { name: "Send" }).click();
  await reply().getByText("Certainly").waitFor();
  expect(await message().inputValue()).toBe("");
  await talkTo("tsukibito");
  expect(await message().inputValue()).toBe("");
  expect(await page.locator(".files li").count()).toBe(0);
  await talkTo("Stock");
  expect(await message().inputValue()).toBe("Count the apples");
});

test("a key closes the list and opens it again", { tags: ["SCREEN-13"] }, async () => {
  await open();
  const list = page.getByRole("navigation", { name: "tsukibito and the experts" });
  const button = page.getByRole("button", { name: "Menu", exact: true });
  const isOpen = () => button.getAttribute("aria-expanded");
  await list.waitFor();

  // It works while typing, and types nothing.
  await message().press("ControlOrMeta+b");
  await list.waitFor({ state: "hidden" });
  expect(await isOpen()).toBe("false");
  expect(await message().inputValue()).toBe("");
  // The numbers work without the list.
  await page.keyboard.press("ControlOrMeta+1");
  await page.reload();
  await button.waitFor();
  expect(await list.isVisible()).toBe(false);
  await button.click();
  await list.waitFor();
  await page.reload();
  await list.waitFor();

  // Holding the key counts once, and other keys don't count.
  await page.keyboard.down("ControlOrMeta");
  await page.keyboard.down("b");
  await page.keyboard.down("b");
  await list.waitFor({ state: "hidden" });
  await page.keyboard.up("b");
  await page.keyboard.up("ControlOrMeta");
  await page.keyboard.press("ControlOrMeta+Shift+B");
  expect(await isOpen()).toBe("false");

  // On a narrow screen the list is on its own.
  await page.keyboard.press("ControlOrMeta+b");
  await list.waitFor();
  await page.setViewportSize({ width: 390, height: 800 });
  await list.waitFor({ state: "hidden" });
  await page.keyboard.press("ControlOrMeta+b");
  await list.waitFor();
  await person("tsukibito").click();
  await list.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1280, height: 800 });
  await list.waitFor();
});
