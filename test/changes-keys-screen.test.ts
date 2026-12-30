import { writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { firstDifference, numberAfter } from "../web/differenceLines.ts";
import { message, open, page, person, readyToSend, send } from "./browser.ts";
import { copy, edit, lines, OPEN, openCopy, opener, pane, part, show } from "./changed-copy.ts";
import { startFakeForge } from "./fake-forge.ts";
import { changeSetting, post, restartWith } from "./harness.ts";
import { addDeveloper, say } from "./published.ts";

const IS_MAC = process.platform === "darwin";
const GO = "ControlOrMeta+d";

const press = async (...keys: string[]) => {
  for (const key of keys) await page.keyboard.press(key);
};
/** The lines that are marked, from the top to the bottom */
const marked = async () =>
  (await pane().locator("[data-line][data-selected-line]").allTextContents()).map((line) => line.trim());
/** Whether the keys go to the message */
const isInMessage = () => message().evaluate((field) => field === document.activeElement);
const added = () => page.locator("footer .part-name").allInnerTexts();
const number = () => pane().getByRole("textbox", { name: "Number of a change to go to" });
/** Which change the user is at, and how many there are */
const place = async () => `${await number().inputValue()} ${await pane().getByText(/^Change\s+of/).innerText()}`.replace(/\s*Change\s*/, " ");
/** How far the differences are scrolled */
const scrolled = () => pane().locator(".differences").evaluate((box) => Math.round(box.scrollTop));
/** How many pixels the marked line is below the top of the differences */
const markedAt = () =>
  pane()
    .locator("[data-line][data-selected-line]")
    .first()
    .evaluate((line) => {
      const box = document.querySelector(".differences")!;
      return Math.round(line.getBoundingClientRect().top - box.getBoundingClientRect().top);
    });

/** Three files, each with a changed line, two that follow each other, and one at the end */
async function openThree(): Promise<string> {
  const names = ["a.txt", "b.txt", "c.txt"];
  const id = await openCopy(Object.fromEntries(names.map((name) => [name, lines(60)])));
  // Nobody looks until all of them are changed.
  await restartWith({ words: [] });
  for (const name of names) {
    const own = (line: string) => `${name[0]} ${line}`;
    writeFileSync(copy(name), lines(60, { 5: own("five"), 30: own("thirty"), 31: own("more"), 60: own("sixty") }));
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await show(id);
  await opener().waitFor();
  return id;
}

test("the user goes through the changes with the keys and adds lines", { tags: ["DEV-36", "DEV-34"] }, async () => {
  await openThree();
  await message().fill("Why");
  // The line above the input says which key it is, for as long as the other one is held.
  const hint = page.locator("[data-hint]");
  await page.keyboard.down("ControlOrMeta");
  await expect.poll(() => hint.evaluateAll((all) => all.map((one) => (one as HTMLElement).dataset.hint))).toEqual(["D"]);
  await page.keyboard.press("d");
  await page.keyboard.up("ControlOrMeta");
  expect(await hint.count()).toBe(0);
  await expect.poll(marked).toEqual(["line 5"]);

  await press("ArrowDown", "Shift+ArrowDown");
  await expect.poll(marked).toEqual(["a five", "line 6"]);
  // The second one is for the note, which says nothing.
  await press("Enter", "Enter");
  await expect.poll(added).toEqual(["a.txt 5–6: a five line 6"]);
  await expect.poll(isInMessage).toBe(true);
  expect(await marked()).toEqual([]);
  // The user goes on where they were.
  await press(GO);
  await expect.poll(marked).toEqual(["line 6"]);
  await press("ArrowUp", "ArrowUp", "ArrowUp", "Shift+ArrowUp");
  await expect.poll(marked).toEqual(["line 3", "line 4"]);

  // Neither way back adds anything or closes the pane.
  await press("Escape");
  await expect.poll(isInMessage).toBe(true);
  await press(GO);
  await expect.poll(marked).toEqual(["line 3"]);
  await press(GO);
  await expect.poll(isInMessage).toBe(true);
  expect(await added()).toHaveLength(1);
  await expect.poll(marked).toEqual([]);
  await message().press("End");
  await page.keyboard.type("?");
  expect(await message().inputValue()).toBe("Why?");

  // From one change to the next, also in the next file, and nowhere after the last one
  await press(GO, "n");
  await expect.poll(marked).toEqual(["line 5"]);
  await press("n", "n");
  await expect.poll(marked).toEqual(["line 60"]);
  await press("ArrowDown");
  await expect.poll(marked).toEqual(["a sixty"]);
  // Lines of two files can't go along together.
  await press("Shift+ArrowDown");
  expect(await marked()).toEqual(["a sixty"]);
  await press("ArrowDown");
  await expect.poll(marked).toEqual(["line 1"]);
  await press("ArrowUp");
  await expect.poll(marked).toEqual(["a sixty"]);
  await press("n", "n", "ArrowDown", "ArrowDown", "ArrowDown");
  await expect.poll(marked).toEqual(["b more"]);
  await press("Shift+N");
  await expect.poll(marked).toEqual(["line 5"]);
  await press("ArrowUp", "Shift+N");
  await expect.poll(marked).toEqual(["line 60"]);
  await press("n", "n", "n", "n", "n", "n", "n", "n");
  await expect.poll(marked).toEqual(["line 60"]);
  await press("ArrowDown", "Enter", "Enter");
  await expect.poll(added).toEqual(["a.txt 5–6: a five line 6", "c.txt 60: c sixty"]);

  // Side by side, a row is a step, with what was there and what there is now.
  await pane().getByRole("button", { name: "Side by side" }).click();
  await expect.poll(() => part("c.txt").locator("[data-code]").count()).toBe(2);
  await press(GO);
  await expect.poll(marked).toEqual(["line 60", "c sixty"]);
  await press("Shift+N", "Shift+ArrowDown", "Enter", "Enter");
  await expect.poll(added).toHaveLength(3);
  expect((await added())[2]).toBe("c.txt 30–31: line 30 line 31 c thirty c more");
});

test("the keys begin where the user is looking", { tags: ["DEV-36", "DEV-37"] }, async () => {
  await openThree();
  await opener().click();
  await part("c.txt").getByText("c sixty").waitFor();
  const box = pane().locator(".differences");
  await box.hover();
  await page.mouse.wheel(0, 700);
  await expect.poll(scrolled).toBe(700);
  const before = await place();
  expect(before).toMatch(/^[45] of 9$/);
  await message().click();
  await press(GO);
  await expect.poll(async () => (await marked()).length).toBe(1);
  expect(await scrolled()).toBe(700);
  expect(await place()).toBe(before);

  // Where nothing in view is changed, it is the first line. The next change is below it.
  await part("b.txt").locator("[data-expand-button]").first().click();
  const early = part("b.txt").getByText("line 15", { exact: true });
  await early.waitFor();
  await page.setViewportSize({ width: 1280, height: 420 });
  await early.evaluate((text) => text.closest("[data-line]")!.scrollIntoView({ block: "start", behavior: "instant" }));
  await press(GO);
  await expect.poll(marked).toEqual(["line 15"]);
  await press("n");
  await expect.poll(marked).toEqual(["line 30"]);

  // What the user has scrolled to counts, also with the keys that scroll.
  await press("Home");
  await expect.poll(marked).toEqual([]);
  await expect.poll(scrolled).toBe(0);
  await press("n");
  await expect.poll(marked).toEqual(["line 5"]);
  // Without a marked line, Esc closes the pane as everywhere.
  await press("Home");
  await expect.poll(marked).toEqual([]);
  await press("Escape");
  await pane().waitFor({ state: "detached" });
});

test("the user goes to a change by its number", { tags: ["DEV-37"] }, async () => {
  await openThree();
  await opener().click();
  await part("c.txt").getByText("c sixty").waitFor();
  await expect.poll(place).toBe("1 of 9");
  // A closed file counts as well.
  await part("c.txt").locator("summary").click();
  await expect.poll(() => part("c.txt").locator("[data-line]").count()).toBe(0);
  await pane().locator(".differences").hover();
  await page.mouse.wheel(0, -2000);
  await expect.poll(place).toBe("1 of 9");
  await page.mouse.wheel(0, 700);
  await expect.poll(place).toMatch(/^[45] of 9$/);

  await number().click();
  await page.keyboard.type("8");
  await press("Enter");
  await expect.poll(marked).toEqual(["line 30"]);
  expect(await place()).toBe("8 of 9");
  await press("ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown");
  await expect.poll(marked).toEqual(["line 33"]);
  expect(await place()).toBe("8 of 9");
  await press("Shift+N", "Shift+N");
  await expect.poll(place).toBe("7 of 9");

  // An IME can give other digits. There is no change after the last one.
  await press("g");
  await page.keyboard.insertText("２０");
  await press("Enter");
  await expect.poll(place).toBe("9 of 9");
  await expect.poll(marked).toEqual(["line 60"]);
  // Neither of these goes anywhere.
  await press("g", "2", "Escape");
  await expect.poll(marked).toEqual(["line 60"]);
  await press("g", "x", "Enter");
  await expect.poll(marked).toEqual(["line 60"]);
  expect(await place()).toBe("9 of 9");
  await press("g", "2", GO);
  await expect.poll(isInMessage).toBe(true);
  expect(await place()).toBe("9 of 9");
});

test("the number of changes stays the same once the files are open", { tags: ["DEV-37", "DEV-31"] }, async () => {
  const id = await openCopy({ "price.py": "one\n\n\ntwo\nthree\n" });
  // Nothing but what is new counts, although there were empty lines before, too.
  writeFileSync(copy("price.py"), "one\n\nnew 1\nnew 2\n\n\ntwo\nthree");
  writeFileSync(copy("new.py"), "one\n\ntwo\n");
  await restartWith({ words: [] });
  const load = Promise.withResolvers<void>();
  await page.route("**/changes/pricer?*", (route) => load.promise.then(() => route.continue()));
  await show(id);
  await opener().click();
  await expect.poll(place).toBe("1 of 3");
  load.resolve();
  await part("price.py").getByText("new 1").waitFor();
  await part("price.py").getByText("No line break at the end of the file").waitFor();
  await part("new.py").getByText("two").waitFor();
  expect(await place()).toBe("1 of 3");
  const types = await part("price.py")
    .locator("[data-line]")
    .evaluateAll((all) => all.map((line) => (line as HTMLElement).dataset.lineType!));
  expect(types.map((type) => ({ "change-addition": "+", "change-deletion": "-" })[type] ?? " ").join("")).toBe("  +++  -+");
});

test("during the work, the keys begin with what was written last", { tags: ["DEV-36"] }, async () => {
  const id = await openThree();
  const finish = Promise.withResolvers<void>();
  await restartWith({ words: ["I ", "have changed it"], calls: [edit("b.txt", "line 45")], until: finish.promise });
  await message().fill("Go");
  await readyToSend();
  await message().press("Enter");
  await expect.poll(() => opener().innerText()).toMatch(/\+13 −13/);
  await press(GO);
  await expect.poll(marked).toEqual(["changed line 45"]);
  finish.resolve();
  await page.getByText("have changed it").waitFor();

  // The line stays where it is on the screen, whatever is written above it.
  const at = await markedAt();
  const more = Array.from({ length: 9 }, (_, index) => `new ${index}`).join("\n");
  await restartWith({ words: ["ok"], calls: [edit("a.txt", "line 10", more), edit("b.txt", "line 8", more)] });
  await say(id);
  await part("b.txt").getByText("new 8").waitFor();
  await part("a.txt").getByText("new 8").waitFor();
  expect(await marked()).toEqual(["changed line 45"]);
  expect(Math.abs((await markedAt()) - at)).toBeLessThan(3);
  await press("Enter", "Enter");
  await expect.poll(added).toEqual(["b.txt 53: changed line 45"]);
});

test("a line keeps its place while other lines are written", { tags: ["DEV-36"] }, () => {
  const before = lines(5);
  expect(firstDifference(before, lines(5, { 3: "new" }))).toBe(3);
  expect(firstDifference(before, lines(4))).toBe(5);
  const longer = lines(5, { 2: "new\nline 2" });
  expect([1, 2, 3, 5].map((number) => numberAfter(number, before, longer))).toEqual([1, 3, 4, 6]);
  expect(numberAfter(4, longer, before)).toBe(3);
  expect(numberAfter(4, before, before)).toBe(4);
});

test("a key closes what is beside a conversation and opens it again", { tags: ["SCREEN-18", "DEV-31"] }, async () => {
  await openThree();
  await message().click();
  await press("ControlOrMeta+.");
  await part("a.txt").getByText("a five").waitFor();
  expect(await isInMessage()).toBe(true);
  await press(GO);
  await expect.poll(marked).toEqual(["line 5"]);
  await press("ControlOrMeta+.");
  await pane().waitFor({ state: "detached" });
  await expect.poll(isInMessage).toBe(true);
  // It comes back as with a press on the line above the input, and the user stays in the message.
  await press("ControlOrMeta+.");
  await part("a.txt").getByText("a five").waitFor();
  expect(await marked()).toEqual([]);
  expect(await isInMessage()).toBe(true);
});

test("in a project, the key brings the changes back with the thread", { tags: ["SCREEN-18"] }, async () => {
  addDeveloper(await startFakeForge());
  const thread = { expert: "dev", title: "Round prices", message: "Round them" };
  const asking = { by: "Like the manager of an entertainer", name: "ask_expert", args: thread };
  await restartWith({ words: ["ok"], calls: [asking, { ...OPEN, by: "Instructions for dev" }] });
  await post("/api/projects", { name: "Prices" });
  await open();
  await person("Prices").click();
  await page.getByText("What comes first for").waitFor();
  await send("Have the prices rounded");
  const beside = page.getByRole("complementary", { name: "Threads, tasks and files" });
  await beside.getByText("Round prices").click();
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await page.getByText("ok", { exact: true }).nth(1).waitFor();
  writeFileSync(copy("price.txt"), "1\n");
  await page.reload();
  await opener().waitFor();
  await message().last().click();
  await press(GO);
  await expect.poll(async () => (await marked()).length).toBe(1);
  await press("ControlOrMeta+.");
  await beside.waitFor({ state: "detached" });
  // The user goes on in the conversation of the project.
  await expect.poll(isInMessage).toBe(true);
  await press("ControlOrMeta+.");
  await part("price.txt").locator("[data-line]").first().waitFor();
});

test("the changes have the keys that the user has chosen", { tags: ["DEV-36", "SCREEN-26"] }, async () => {
  await openThree();
  await changeSetting(["shortcuts", "changes"], "Mod+Shift+K");
  await page.reload();
  await opener().waitFor();
  await message().click();
  await page.keyboard.down("ControlOrMeta");
  await expect.poll(() => page.locator("[data-hint]").getAttribute("data-hint")).toBe(IS_MAC ? "⇧K" : "Shift+K");
  await page.keyboard.up("ControlOrMeta");
  await press("ControlOrMeta+Shift+K");
  await expect.poll(marked).toEqual(["line 5"]);
});
