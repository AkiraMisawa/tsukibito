import { chmodSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, test } from "vitest";
import { card, page } from "./browser.ts";
import { copy, lines, openCopy, opener, pane, part, show } from "./changed-copy.ts";
import { ANSWERS } from "./fake-forge.ts";
import { FIRST, home, post, restartWith, watchUntil } from "./harness.ts";
import { propose } from "./published.ts";

const NAMES = ["a.txt", "b.txt", "c.txt"];

/** Three files that an expert has changed, and the pane beside the conversation */
async function openThree(): Promise<string> {
  const id = await openCopy(Object.fromEntries(NAMES.map((name) => [name, lines(20)])));
  await restartWith({ words: [] });
  for (const name of NAMES) writeFileSync(copy(name), lines(20, { 3: `third of ${name}` }));
  await show(id);
  await opener().click();
  await expect.poll(openFiles).toEqual(NAMES);
  return id;
}

const inDifferences = (name: string) => pane().locator(".differences details").filter({ has: page.locator(`b:text-is("${name}")`) });
const box = (name: string) => inDifferences(name).getByRole("checkbox", { name: `I have seen ${name}` });
const openFiles = () => pane().locator(".differences details[open] b").allInnerTexts();
/** What the list at the top says about each file */
const listed = async () =>
  (await pane().getByRole("navigation").getByRole("button").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
/** The app looks at the files again when somebody opens the conversation. */
async function lookAgain(): Promise<void> {
  await page.reload();
  await opener().click();
}
/** The lines of a file that are different */
const changed = async (name: string) =>
  (await inDifferences(name).locator('[data-line][data-line-type^="change-"]').allTextContents()).map((line) => line.trim());
const marked = async () => (await pane().locator("[data-line][data-selected-line]").allTextContents()).map((line) => line.trim());

test("a file that the user has seen is closed until it changes again", { tags: ["DEV-53"] }, async () => {
  await openThree();
  const count = pane().getByText(/^Seen \d+\/\d+$/);
  expect(await count.count()).toBe(0);
  // A press on the word does the same as one on the box.
  await inDifferences("a.txt").getByText("Seen", { exact: true }).click();
  await box("b.txt").click();
  await expect.poll(openFiles).toEqual(["c.txt"]);
  expect(await count.innerText()).toBe("Seen 2/3");
  expect(await listed()).toEqual(["M a.txt Seen +1 −1", "M b.txt Seen +1 −1", "M c.txt +1 −1"]);
  // Looking once more doesn't take the mark away.
  await inDifferences("b.txt").locator("summary b").click();
  await expect.poll(openFiles).toEqual(["b.txt", "c.txt"]);
  expect(await box("b.txt").isChecked()).toBe(true);
  await box("b.txt").click();
  await expect.poll(() => count.innerText()).toBe("Seen 1/3");
  expect(await openFiles()).toEqual(["b.txt", "c.txt"]);

  await lookAgain();
  await expect.poll(openFiles).toEqual(["b.txt", "c.txt"]);
  expect(await box("a.txt").isChecked()).toBe(true);
  writeFileSync(copy("a.txt"), lines(20, { 3: "third of a.txt", 18: "new" }));
  await lookAgain();
  await expect.poll(openFiles).toEqual(NAMES);
  expect(await box("a.txt").isChecked()).toBe(false);
  expect(await count.count()).toBe(0);
  expect(await listed()).toContain("M a.txt Changed since you saw it +2 −2");
  await expect.poll(() => changed("a.txt")).toEqual(["line 18", "new"]);
  await part("a.txt").getByRole("button", { name: "Show the whole change" }).click();
  await expect.poll(() => changed("a.txt")).toEqual(["line 3", "third of a.txt", "line 18", "new"]);
  await part("a.txt").getByRole("button", { name: "Show only what is new" }).click();
  await expect.poll(() => changed("a.txt")).toEqual(["line 18", "new"]);

  await box("a.txt").click();
  await expect.poll(openFiles).toEqual(["b.txt", "c.txt"]);
  // As it was when the user saw it first, but that is another state again.
  writeFileSync(copy("a.txt"), lines(20, { 3: "third of a.txt" }));
  await lookAgain();
  await expect.poll(() => changed("a.txt")).toEqual(["new", "line 18"]);
});

test.skipIf(process.platform === "win32")("other rights take the mark away", { tags: ["DEV-53"] }, async () => {
  await openThree();
  await box("a.txt").click();
  await expect.poll(openFiles).toEqual(["b.txt", "c.txt"]);
  chmodSync(copy("a.txt"), 0o755);
  await lookAgain();
  await expect.poll(openFiles).toEqual(NAMES);
  await inDifferences("a.txt").getByText("What the file says is the same.").waitFor();
  await inDifferences("a.txt").getByRole("button", { name: "Show the whole change" }).click();
  await expect.poll(() => changed("a.txt")).toEqual(["line 3", "third of a.txt"]);
});

test("the whole change is there if what the user saw is lost", { tags: ["DEV-53"] }, async () => {
  const id = await openThree();
  const { changes } = await watchUntil(id, ({ changes }) => changes?.[0]?.files.length === 3);
  const { after } = changes![0]!.files[0]!.texts!;
  await box("a.txt").click();
  await expect.poll(openFiles).toEqual(["b.txt", "c.txt"]);
  const object = readdirSync(home, { recursive: true, encoding: "utf8" }).find((path) => basename(path) === after!.slice(2))!;
  renameSync(join(home, object), join(home, `${object}.gone`));
  writeFileSync(copy("a.txt"), lines(20, { 3: "third of a.txt", 18: "new" }));
  await lookAgain();
  await expect.poll(() => changed("a.txt")).toEqual(["line 3", "third of a.txt", "line 18", "new"]);
  await inDifferences("a.txt").getByText("The whole change, also what you have seen.").waitFor();
});

test("V marks a file as seen and goes on with the next one", { tags: ["DEV-53", "DEV-36"] }, async () => {
  await openThree();
  await box("b.txt").click();
  await pane().locator(".differences").focus();
  // Nothing is marked yet, so there is no file that the user has seen.
  await page.keyboard.press("v");
  await expect.poll(marked).toEqual(["line 3"]);
  expect(await openFiles()).toEqual(["a.txt", "c.txt"]);
  await page.keyboard.press("v");
  await expect.poll(openFiles).toEqual(["c.txt"]);
  await expect.poll(marked).toEqual(["line 3"]);
  await page.keyboard.press("ArrowDown");
  await expect.poll(marked).toEqual(["third of c.txt"]);
  await page.keyboard.press("v");
  await expect.poll(openFiles).toEqual([]);
  await pane().getByText("Seen 3/3").waitFor();
  await pane().getByRole("button", { name: "Open all" }).click();
  await expect.poll(openFiles).toEqual(NAMES);
});

test("the card that asks about a change knows what the user has seen", { tags: ["DEV-53", "DEV-7"] }, async () => {
  const id = await openThree();
  await box("a.txt").click();
  await box("b.txt").click();
  await expect.poll(openFiles).toEqual(["c.txt"]);
  writeFileSync(copy("b.txt"), lines(20, { 3: "third of b.txt", 18: "new" }));
  await lookAgain();
  await expect.poll(openFiles).toEqual(["b.txt", "c.txt"]);

  const { args } = propose({ title: "Change them", description: "As asked", branch: "three" });
  await restartWith({ words: ["Published"], calls: [{ name: "propose_change", args: { ...args, ...ANSWERS } }] });
  await post(`/api/chats/${id}/messages`, { text: "Publish it", model: FIRST });
  await card().getByText("May I open a pull request").waitFor();
  const file = (name: string) => card().locator(".changed-files details").filter({ has: page.locator(`b:text-is("${name}")`) });
  const seen = (name: string) => file(name).getByRole("checkbox", { name: `I have seen ${name}` });
  const open = () => card().locator(".changed-files details[open] b").allInnerTexts();
  expect(await open()).toEqual(["b.txt", "c.txt"]);
  expect(await seen("a.txt").isChecked()).toBe(true);
  await file("b.txt").getByText("Changed since you saw it").waitFor();
  await seen("c.txt").click();
  await expect.poll(open).toEqual(["b.txt"]);
  // The pane is the same place to the user.
  await expect.poll(() => box("c.txt").isChecked()).toBe(true);
  await seen("c.txt").click();
  await expect.poll(open).toEqual(["b.txt", "c.txt"]);
});
