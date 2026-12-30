import { writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { open, page } from "./browser.ts";
import { startFakeForge } from "./fake-forge.ts";
import { say } from "./published.ts";
import { begin, copy, CUT, REST, run, search, setPrice, verify, work } from "./verified.ts";

const box = () => page.getByRole("region", { name: "Done when" });
const pane = () => page.getByRole("complementary", { name: "Evidence" });
const lines = () => box().getByRole("listitem").allInnerTexts();
const marks = () => box().getByRole("img").evaluateAll((all) => all.map((each) => each.getAttribute("aria-label")));
const show = async (id: string) => {
  await open();
  await page.evaluate((id) => void (location.hash = id), id);
  await box().waitFor();
};

test("the user sees what is verified, and what shows it", { tags: ["DEV-41", "DEV-42"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  await work(
    id,
    ...[run(search("3")), verify(CUT, { holds: false, said: "There is no 3", commands: [search("3")] })],
    ...[run(search("2")), verify(CUT, { said: "Line 2 is 2", commands: [search("2")] })],
  );
  await show(id);
  await box().getByText("Verified 1/2").waitFor();
  await expect.poll(lines).toEqual([`${CUT}\nLine 2 is 2`, `${REST}\na search · your request`]);
  expect(await marks()).toEqual(["Verified", "Not verified yet"]);

  await box().getByRole("button", { name: REST }).click();
  await pane().getByText("The evidence appears here once it is verified.").waitFor();
  await box().getByRole("button", { name: CUT }).click();
  await pane().getByRole("heading", { name: search("2") }).waitFor();
  const latest = await pane().innerText();
  expect(latest).toMatch(/Result\s+Holds\s+Verified at\s+\d\d:\d\d\s+In the words of Developer\s+Line 2 is 2/);
  expect(latest).toMatch(/Ended well.*\s+price\.txt:2:2/);
  expect(latest).toContain("The app has kept the commands, their outputs and the pictures itself");

  // What was seen before is folded, and read once it is opened.
  expect(await pane().getByText(search("3")).count()).toBe(0);
  await pane().getByText(/^Before, at \d\d:\d\d: Doesn't hold · There is no 3$/).click();
  await pane().getByRole("heading", { name: search("3") }).waitFor();
  await pane().getByText("Failed with exit code 1").waitFor();
  await pane().getByText("It wrote nothing.").waitFor();

  // Once something has changed, it has to be verified again.
  setPrice("4");
  await say(id);
  await box().getByText("Verified 0/2").waitFor();
  await expect.poll(async () => (await lines())[0]).toBe(`${CUT}\nSomething has changed since, so it has to be verified again`);
  await expect.poll(async () => (await marks())[0]).toBe("To verify again");
  await pane().getByText("Holds. It doesn't count any more, because something has changed since").waitFor();
});

test("the user says beside the conversation how to verify a condition", { tags: ["DEV-40", "DEV-41"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  await work(id, run(search("3")), verify(CUT, { holds: false, said: "There is no 3", commands: [search("3")] }));
  await show(id);
  await expect.poll(lines).toEqual([`${CUT}\nThere is no 3`, `${REST}\na search · your request`]);
  expect((await marks())[0]).toBe("Doesn't hold");
  await box().getByRole("button", { name: CUT }).click();
  await pane().getByRole("button", { name: "Say how to verify it" }).click();
  const field = pane().getByRole("textbox", { name: "How to verify it" });
  await pane().getByText(/^Once it has worked for a change, experts verify like this in later requests/).waitFor();
  expect(await field.inputValue()).toBe("a search");
  await field.fill("a look at the page");
  await pane().getByRole("button", { name: "Save" }).click();
  await pane().getByText("Your way: a look at the page · your request").waitFor();
  await expect.poll(async () => (await lines())[0]).toBe(`${CUT}\nYour way: a look at the page · your request`);
  // What was seen in another way is gone.
  await pane().getByText("The evidence appears here once it is verified.").waitFor();
});

test("a table that a command has written is a grid", { tags: ["DEV-42"] }, async () => {
  const id = await begin(await startFakeForge());
  setPrice("2");
  const output = ["Two trades compared", "", "| trade | before | after |", "|---|---|---|", "| swap | 1.20 | 1.20 |", "| cap | 0.31 | 0.32 |", "", "1 differs"];
  writeFileSync(copy("compared.md"), output.join("\n"));
  const compare = "cat compared.md";
  await work(id, run(compare), verify(REST, { holds: false, said: "The cap differs", commands: [compare] }));
  await show(id);
  await box().getByRole("button", { name: REST }).click();
  await pane().getByRole("gridcell", { name: "cap" }).waitFor();
  expect(await pane().getByRole("gridcell").allTextContents()).toEqual(["swap", "1.20", "1.20", "cap", "0.31", "0.32"]);
  expect(await pane().locator("pre").allTextContents()).toEqual(["Two trades compared", "1 differs"]);
});
