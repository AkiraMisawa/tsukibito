import { writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { message, page, readyToSend, reply } from "./browser.ts";
import { copy, edit, lines, openCopy, opener, pane, part, show } from "./changed-copy.ts";
import type { Call } from "./fake-azure.ts";
import { azure, restartWith } from "./harness.ts";
import { say } from "./published.ts";

const GO = "ControlOrMeta+d";

const answer = (id: number, changed: boolean, said: string): Call => ({ name: "answer_note", args: { id, changed, said } });
const press = async (...keys: string[]) => {
  for (const key of keys) await page.keyboard.press(key);
};
const field = () => pane().getByRole("textbox", { name: /^Note on / });
/** The notes in the pane, from the top to the bottom */
const notes = async () => {
  const texts = await pane().getByRole("region", { name: /^Note on / }).allInnerTexts();
  return texts.map((text) => text.replace(/\s+/g, " ").trim());
};
/** What stands above the message field */
const added = async () => (await page.locator("footer .part .part-name").allTextContents()).map((text) => text.replace(/\s+/g, " ").trim());
const marked = async () => (await pane().locator("[data-line][data-selected-line]").allTextContents()).map((line) => line.trim());
/** Whether a note stands right below a line */
const isBelow = (text: string, line: string) =>
  pane().getByRole("region", { name: /^Note on / }).filter({ hasText: text }).evaluate((note, line) => {
    const { top } = note.getBoundingClientRect();
    const above = [...note.closest("diffs-container")!.shadowRoot!.querySelectorAll("[data-line]")]
      .map((each) => ({ text: each.textContent.trim(), bottom: each.getBoundingClientRect().bottom }))
      .filter(({ bottom }) => bottom <= top + 1);
    return above.at(-1)?.text === line;
  }, line);

/** Two files, each with two changes */
async function openTwo(): Promise<string> {
  const names = ["a.txt", "b.txt"];
  const id = await openCopy(Object.fromEntries(names.map((name) => [name, lines(40)])));
  await restartWith({ words: ["ok"] });
  for (const name of names) writeFileSync(copy(name), lines(40, { 5: `five of ${name}`, 30: `thirty of ${name}` }));
  await show(id);
  await opener().click();
  await part("b.txt").getByText("thirty of b.txt").waitFor();
  return id;
}

test("the user writes notes on lines and sends them together", { tags: ["DEV-54", "DEV-55", "DEV-36"] }, async () => {
  await openTwo();
  await message().press(GO);
  await expect.poll(marked).toEqual(["line 5"]);
  // Whatever is typed right after the key goes into the note.
  await press("ArrowDown", "Enter");
  await page.keyboard.type("Never gone, name it");
  await expect.poll(() => field().inputValue()).toBe("Never gone, name it");
  expect(await marked()).toEqual(["five of a.txt"]);
  expect(await isBelow("Enter keeps it", "five of a.txt")).toBe(true);
  await press("Enter");
  await expect.poll(notes).toEqual(["Not sent yet Edit Delete Never gone, name it"]);
  await expect.poll(added).toEqual(["a.txt 5: Never gone, name it"]);
  // The user goes on from there.
  await expect.poll(marked).toEqual(["five of a.txt"]);
  await press("n", "ArrowDown", "Shift+ArrowDown", "Enter");
  await page.keyboard.type("Why");
  // Neither of them keeps what was typed last.
  await press("Escape");
  await expect.poll(added).toHaveLength(1);
  await expect.poll(marked).toEqual(["line 31"]);

  // A note that the user corrects is still the same one.
  await pane().getByRole("button", { name: "Edit" }).click();
  await press("End");
  await page.keyboard.type("!");
  await press("Escape");
  await expect.poll(added).toEqual(["a.txt 5: Never gone, name it"]);
  await pane().getByRole("button", { name: "Edit" }).click();
  await field().fill("Name it");
  await field().press("Shift+Enter");
  await page.keyboard.type("please");
  await pane().getByRole("button", { name: "Keep" }).click();
  await expect.poll(notes).toEqual(["Not sent yet Edit Delete Name it please"]);

  // It waits for the user, also after a reload, and a press above the message field leads to it.
  await page.reload();
  await expect.poll(added).toEqual(["a.txt 5: Name it please"]);
  await page.getByRole("button", { name: "a.txt 5: Name it please" }).click();
  await pane().getByText("Name it please").waitFor();
  const line = part("b.txt").getByText("thirty of b.txt", { exact: true });
  await line.hover();
  await pane().getByRole("button", { name: "Write about this line" }).click();
  await page.keyboard.type("Is that right?");

  const finish = Promise.withResolvers<void>();
  const calls = [edit("a.txt", "line 2", "line 2\nmore\nmore"), answer(1, true, "It has a name now"), answer(2, false, "It is right")];
  await restartWith({ words: ["I ", "am done"], calls, until: finish.promise });
  await readyToSend();
  await message().fill("Both, please");
  await field().press("ControlOrMeta+Enter");
  await reply().filter({ hasText: "I" }).last().waitFor();
  await expect.poll(added).toEqual([]);
  expect(await message().inputValue()).toBe("");
  expect(JSON.stringify(azure.requests[0]!.body)).toContain('<note id=\\"2\\">\\nIs that right?\\n</note>\\nBoth, please');
  const own = page.locator(".message.user").last();
  expect((await own.innerText()).split("\n").filter(Boolean)).toEqual(["a.txt 5", "Name it", "please", "b.txt 30", "Is that right?", "Both, please"]);
  await expect.poll(notes).toEqual([
    "Your note Write again Put away Name it please Changed. It has a name now",
    "Your note Write again Put away Is that right? Not changed. It is right",
  ]);
  // It is still below its line, which has another number now.
  await expect.poll(() => isBelow("Name it", "five of a.txt")).toBe(true);
  finish.resolve();

  await pane().getByRole("button", { name: "Put away" }).first().click();
  await expect.poll(notes).toHaveLength(1);
  await pane().getByRole("button", { name: "Write again" }).click();
  await page.keyboard.type("Sure?");
  await press("Enter");
  await expect.poll(added).toEqual(["b.txt 30: Sure?"]);
  await pane().getByRole("button", { name: "Delete" }).click();
  await expect.poll(added).toEqual([]);
  await expect.poll(notes).toHaveLength(1);
});

test("a note says how it stands", { tags: ["DEV-55"] }, async () => {
  await openTwo();
  await part("a.txt").getByText("five of a.txt", { exact: true }).hover();
  await pane().getByRole("button", { name: "Write about this line" }).click();
  await page.keyboard.type("Why?");
  const finish = Promise.withResolvers<void>();
  await restartWith({ words: ["I ", "am done"], until: finish.promise });
  await readyToSend();
  // The button of the message sends a note that the user is still writing, too.
  await page.getByRole("button", { name: "Send" }).click();
  await expect.poll(notes).toEqual(["Being looked at Write again Put away Why?"]);
  finish.resolve();
  await expect.poll(notes).toEqual(["No answer yet Write again Put away Why?"]);
});

test("a note whose lines are gone shows them", { tags: ["DEV-56"] }, async () => {
  const id = await openTwo();
  for (const text of ["five of a.txt", "thirty of b.txt"]) {
    await pane().getByText(text, { exact: true }).hover();
    await pane().getByRole("button", { name: "Write about this line" }).click();
    await page.keyboard.type(`About ${text}`);
    await press("Enter");
  }
  await expect.poll(added).toHaveLength(2);
  await part("b.txt").locator("summary b").click();
  await part("b.txt").locator("summary").getByText("1 note").waitFor();
  await page.getByRole("button", { name: /^b\.txt 30: / }).click();
  await part("b.txt").getByText("About thirty of b.txt").waitFor();

  writeFileSync(copy("a.txt"), lines(40, { 30: "thirty of a.txt" }));
  writeFileSync(copy("b.txt"), lines(40));
  await say(id);
  const lost = "It was about these lines:";
  await expect.poll(notes).toEqual([
    `b.txt 30 Not sent yet Edit Delete ${lost} +thirty of b.txt About thirty of b.txt`,
    `Not sent yet Edit Delete ${lost} +five of a.txt About five of a.txt`,
  ]);
  writeFileSync(copy("a.txt"), lines(40, { 5: "five of a.txt" }));
  await say(id);
  await expect.poll(notes).toHaveLength(2);
  await expect.poll(() => isBelow("About five", "five of a.txt")).toBe(true);
  // A line that somebody has written anew keeps its note.
  writeFileSync(copy("a.txt"), lines(40, { 5: "five of all a.txt" }));
  await say(id);
  await expect.poll(async () => (await notes()).at(-1)).toBe(`Not sent yet Edit Delete ${lost} +five of a.txt About five of a.txt`);
  expect(await isBelow("About five", "five of all a.txt")).toBe(true);

  // The library hides a line without a change close to it.
  await part("a.txt").getByText("line 4", { exact: true }).hover();
  await pane().getByRole("button", { name: "Write about this line" }).click();
  await page.keyboard.type("About four");
  await press("Enter");
  await expect.poll(() => isBelow("About four", "line 4")).toBe(true);
  writeFileSync(copy("a.txt"), lines(40, { 30: "thirty of a.txt" }));
  await say(id);
  await expect.poll(async () => (await notes()).at(-1)).toBe(`Not sent yet Edit Delete ${lost} line 4 About four`);
});
