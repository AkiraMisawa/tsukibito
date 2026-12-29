import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator } from "playwright-core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Activity, ChangedFile } from "../shared/chat.ts";
import { en } from "../shared/locales/en.ts";
import { FileList } from "../web/ChangesPane.tsx";
import { describeActivity } from "../web/requests.ts";
import { message, open, page, person, readyToSend } from "./browser.ts";
import type { Call } from "./fake-azure.ts";
import { copies, startFakeForge } from "./fake-forge.ts";
import { azure, createChat, post, restartWith } from "./harness.ts";
import { addDeveloper, say } from "./published.ts";

const OPEN: Call = { name: "open_repository", args: { repository: "pricer" } };
const lines = (count: number, change: Record<number, string> = {}) =>
  Array.from({ length: count }, (_, index) => `${change[index + 1] ?? `line ${index + 1}`}\n`).join("");

/** A file in the copy of the first request */
const copy = (...path: string[]) => join(copies()[0]!, ...path);
const pane = () => page.getByRole("complementary", { name: "Changes" });
/** A file with its differences */
const part = (name: string) => pane().locator("details").filter({ hasText: name });
const opener = () => page.locator("footer").getByRole("button", { name: /changed file/ });

/** Opens the conversation of an expert that has a copy of these files. */
async function openCopy(files: Record<string, string>): Promise<string> {
  addDeveloper(await startFakeForge({ files }));
  await restartWith({ words: ["ok"], calls: [OPEN] });
  const id = await createChat({ expert: "dev" });
  await say(id);
  return id;
}

async function show(id: string): Promise<void> {
  await open();
  await page.evaluate((id) => (location.hash = `#${id}`), id);
}

test("the user reads what is different beside the conversation", { tags: ["DEV-31", "SCREEN-10"] }, async () => {
  const id = await openCopy({ "src/price.py": lines(40), "old.txt": "old\n" });
  await show(id);
  await message().waitFor();
  expect(await opener().count()).toBe(0);

  writeFileSync(copy("src", "price.py"), lines(40, { 20: "line twenty" }));
  writeFileSync(copy("raw.bin"), Buffer.from([0, 1, 2]));
  await page.reload();
  await expect.poll(() => opener().innerText()).toMatch(/2 changed files\s+\+1 −1/);
  expect(await pane().count()).toBe(0);
  await opener().click();
  const price = part("price.py");
  await price.getByText("line twenty").waitFor();
  await price.getByText("line 20", { exact: true }).waitFor();
  expect(await price.locator("summary").innerText()).toMatch(/M\s*price\.py\s+src\s*\+1 −1/);
  await part("raw.bin").getByText("it isn't text").waitFor();

  // The lines around it come on request.
  expect(await price.getByText("line 2", { exact: true }).count()).toBe(0);
  await price.getByText("unchanged lines").first().waitFor();
  await price.locator("[data-expand-button]").first().click();
  await price.getByText("line 2", { exact: true }).waitFor();

  const sides = () => price.locator("[data-code]").count();
  expect(await sides()).toBe(1);
  await pane().getByRole("button", { name: "Side by side" }).click();
  await expect.poll(sides).toBe(2);

  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.keyboard.press("Escape");
  await pane().waitFor({ state: "detached" });
  expect(await opener().getAttribute("aria-expanded")).toBe("false");
});

test("in the thread of a project, the changes take the place of its conversation", { tags: ["DEV-31"] }, async () => {
  addDeveloper(await startFakeForge());
  const thread = { expert: "dev", title: "Round prices", message: "Round them" };
  const asking = { by: "Like the manager of an entertainer", name: "ask_expert", args: thread };
  await restartWith({ words: ["ok"], calls: [asking, { ...OPEN, by: "Instructions for dev" }] });
  await post("/api/projects", { name: "Prices" });
  await open();
  await person("Prices").click();
  await page.getByText("What comes first for").waitFor();
  await message().fill("Have the prices rounded");
  await readyToSend();
  await message().press("Enter");
  await page.getByRole("complementary", { name: "Threads, tasks and files" }).getByText("Round prices").click();
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await page.getByText("ok", { exact: true }).nth(1).waitFor();
  writeFileSync(copy("price.txt"), "1\n");
  await page.reload();
  const asked = page.locator(".message.user", { hasText: "Have the prices rounded" });
  await asked.waitFor();
  await opener().click();
  await part("price.txt").locator("[data-line]").first().waitFor();
  expect(await asked.isVisible()).toBe(false);
  expect(await pane().evaluate((pane) => pane.clientWidth / innerWidth)).toBeGreaterThan(0.4);
  await pane().getByRole("button", { name: "Close" }).click();
  await expect.poll(() => asked.isVisible()).toBe(true);
});

test("what is written comes into view until the user reads something else", { tags: ["DEV-32"] }, async () => {
  const names = ["a.txt", "b.txt", "c.txt", "d.txt"];
  const id = await openCopy(Object.fromEntries(names.map((name) => [name, lines(80)])));
  // Nobody looks until all of them are changed.
  await restartWith({ words: [] });
  const all = Object.fromEntries(Array.from({ length: 80 }, (_, index) => [index + 1, `new ${index + 1}`]));
  for (const name of names) writeFileSync(copy(name), lines(80, all));
  const edit = (name: string, line: string): Call => ({
    name: "edit",
    args: { path: copy(name), old_str: `${line}\n`, new_str: `changed ${line}\n` },
  });
  const finish = Promise.withResolvers<void>();
  /** Has the expert make a change, and holds the end of its reply. */
  const begin = async (call: Call) => {
    await restartWith({ words: ["I ", "have changed it"], calls: [call], until: finish.promise });
    // The page finds the app again by itself.
    await message().fill("Go");
    await readyToSend();
    await message().press("Enter");
  };
  /** How far a part of the pane is below the top of the differences, in shares of their height */
  const at = (part: Locator) =>
    part.evaluate((part) => {
      const box = document.querySelector(".differences")!.getBoundingClientRect();
      return Math.round((10 * (part.getBoundingClientRect().top - box.top)) / box.height) / 10;
    });
  const follow = pane().getByRole("button", { name: "Follow the work" });
  await show(id);
  await opener().click();
  await part("d.txt").getByText("new 80").waitFor();
  expect(await at(part("a.txt"))).toBe(0);
  expect(await follow.count()).toBe(0);

  await begin(edit("c.txt", "new 60"));
  const change = part("c.txt").getByText("changed new 60");
  await change.waitFor();
  await expect.poll(() => at(change)).toBe(0.3);
  expect(await follow.getAttribute("aria-pressed")).toBe("true");

  await pane().getByRole("navigation").getByRole("button", { name: /a\.txt/ }).click();
  await expect.poll(() => at(part("a.txt"))).toBe(0);
  expect(await follow.getAttribute("aria-pressed")).toBe("false");
  await follow.click();
  await expect.poll(() => at(part("c.txt"))).toBe(0);
  finish.resolve();
  // Then there is nothing to follow.
  await follow.waitFor({ state: "detached" });

  // What the user chooses stays there while what stands above it loads.
  const load = Promise.withResolvers<void>();
  await page.route("**/changes/pricer?*", async (route) => {
    await load.promise;
    await route.continue();
  });
  await page.reload();
  await opener().click();
  await pane().getByRole("navigation").getByRole("button", { name: /c\.txt/ }).click();
  load.resolve();
  await part("c.txt").getByText("changed new 60").waitFor();
  await expect.poll(() => at(part("c.txt"))).toBe(0);
});

test("the user adds lines to a message", { tags: ["DEV-34", "PROJ-41"] }, async () => {
  const id = await openCopy({ "src/price.py": lines(12) });
  writeFileSync(copy("src", "price.py"), lines(12, { 5: "added", 6: "line six" }).replace("added", "line 5\nadded"));
  const hasColours = Promise.withResolvers<void>();
  await page.route("**/assets/python-*.js", (route) => hasColours.promise.then(() => route.continue()));
  await show(id);
  await opener().click();
  const add = pane().getByRole("button", { name: "Add to message" });
  const row = (text: string) => part("price.py").getByText(text, { exact: true });
  const marked = () => part("price.py").locator("[data-line][data-selected-line]");
  /** Pulls the button of a line to another one */
  const pull = async (from: Locator, to: Locator) => {
    await from.hover();
    await add.hover();
    await page.mouse.down();
    await to.hover();
    await expect.poll(() => marked().count()).toBeGreaterThan(1);
    await page.mouse.up();
    await expect.poll(() => marked().count()).toBe(0);
  };
  await row("line six").hover();
  // It stays under a pointer that rests when the lines are drawn again, here with their colours.
  await add.waitFor();
  hasColours.resolve();
  await expect.poll(() => part("price.py").locator("[data-line] span[style]").count()).toBeGreaterThan(0);
  await add.click();
  const added = () => page.locator("footer .part-name").allInnerTexts();
  await expect.poll(added).toEqual(["price.py 7: line six"]);
  // The same doesn't come twice.
  await add.click();
  await pull(row("line 7"), row("added"));
  await expect.poll(added).toEqual(["price.py 7: line six", "price.py 6–8: added line 6 line six line 7"]);
  await row("line 6").hover();
  await add.click();
  await pane().getByRole("button", { name: "Side by side" }).click();
  await expect.poll(() => part("price.py").locator("[data-code]").count()).toBe(2);
  // From what there is now to what was there before
  await pull(row("line 8").last(), row("line 6"));
  // Only on the side of what was there before. A line that is still there has the number that it has now.
  await pull(row("line 6"), row("line 7").first());
  await expect.poll(added).toHaveLength(5);

  await message().fill("Why?");
  await message().press("Enter");
  await page.locator(".message.user", { hasText: "Why?" }).getByText("price.py 6–8").waitFor();
  const lineOf = (lines: string, text: string, kind = "changed") =>
    `<${kind}-lines file="pricer/src/price.py" lines="${lines}">\n${text}\n</${kind}-lines>`;
  const expected = [
    lineOf("7", "+line six"),
    lineOf("6-8", "+added\n-line 6\n+line six\n line 7"),
    lineOf("6", "-line 6", "deleted"),
    lineOf("7-9", "-line 6\n+line six\n line 7\n line 8"),
    lineOf("8", "-line 6\n line 7"),
  ];
  await expect.poll(() => JSON.stringify(azure.requests.at(-1)?.body.input)).toContain(JSON.stringify([...expected, "Why?"].join("\n")).slice(1, -1));
});

test("the conversation and the list name the file that is being written", { tags: ["DEV-32"] }, () => {
  const describe = (activity: Activity) => describeActivity(activity, en);
  expect(describe({ tool: "edit", file: "/work/pricer/src/price.py" })).toBe("Writing price.py");
  expect(describe({ tool: "create", file: "C:\\work\\pricer\\src\\price.py" })).toBe("Writing price.py");
  // It can be several files at once.
  expect(describe({ tool: "apply_patch" })).toBe("Writing files");

  const files = ["price.py", "src/price.py"].map((path): ChangedFile => ({ path, added: 1, removed: 0, state: "changed", texts: null }));
  const marked = (writing: string | undefined) => {
    const copies = [{ repository: "pricer", files }];
    const list = renderToStaticMarkup(createElement(FileList, { copies, writing, onChoose() {} }));
    return [...list.matchAll(/title="([^"]+)"><b>[^<]+<\/b><em>/g)].map(([, path]) => path);
  };
  expect(marked("/work/pricer/src/price.py")).toEqual(["src/price.py"]);
  expect(marked("C:\\work\\pricer\\price.py")).toEqual(["price.py"]);
  expect(marked(undefined)).toEqual([]);
});
