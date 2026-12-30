import { expect, test } from "vitest";
import { chatLink } from "../web/place.ts";
import { open, page } from "./browser.ts";
import type { Call } from "./fake-azure.ts";
import { startFakeForge } from "./fake-forge.ts";
import { restartWith } from "./harness.ts";
import { begin, CUT, REST, setPrice, work } from "./verified.ts";

const card = () => page.getByRole("region", { name: "Decision" });
const box = () => page.getByRole("region", { name: "Done when" });
const pane = () => page.getByRole("complementary", { name: "Evidence" });
const looking = () => pane().getByRole("region", { name: "Look yourself" });
/** What stands above the open thread */
const above = () => page.locator(".topic");
const messages = () => page.locator(".message.user").allInnerTexts();
const ask = (more: object = {}): Call => ({
  name: "ask_about_conditions",
  args: {
    conditions: [CUT, REST],
    why: "The page needs prices.example",
    tried: ["Opened it without: it stays empty", "Looked for saved prices: there are none"],
    look: "Open the page of prices, and read the second line",
    ...more,
  },
});

/** An expert that can't verify either condition */
async function show(more?: object): Promise<string> {
  const id = await begin(await startFakeForge());
  setPrice("2");
  await work(id, ask(more));
  await restartWith({ words: ["Thanks"] });
  await open();
  await page.evaluate((link) => void (location.hash = link), chatLink(id));
  await card().waitFor();
  return id;
}

test("the user looks themselves at what can't be verified", { tags: ["DEV-44", "DEV-47"] }, async () => {
  await show();
  await above().getByText("Not done 0/2").waitFor();
  const text = await card().innerText();
  expect(text).toMatch(new RegExp(`Not done yet\\s+There is no evidence for:\\s+${CUT}\\s+${REST}`));
  expect(text).toMatch(/Reason in the words of the expert\s+The page needs prices\.example/);
  expect(text).toMatch(/Opened it without: it stays empty\s+Looked for saved prices: there are none/);
  // Nothing would have to be opened, so that isn't offered.
  expect(await card().getByRole("button", { name: /^Allow/ }).count()).toBe(0);

  await card().getByRole("button", { name: "Look yourself" }).click();
  await pane().getByRole("heading", { name: CUT }).waitFor();
  await looking().getByText("Open the page of prices, and read the second line").waitFor();
  // What the user wants to change about the condition, they say on the card.
  expect(await pane().getByRole("button", { name: "Rewrite" }).count()).toBe(0);
  await looking().getByRole("button", { name: "It holds" }).click();

  // The other one follows.
  await pane().getByRole("heading", { name: REST }).waitFor();
  await box().getByText("Verified 1/2").waitFor();
  await above().getByText("Not done 1/2").waitFor();
  await expect.poll(() => card().getByRole("listitem").allInnerTexts()).not.toContain(CUT);
  await looking().getByRole("textbox", { name: "What you saw, if you like" }).fill("The third one is gone");
  await looking().getByRole("button", { name: "It doesn't hold" }).click();
  await card().waitFor({ state: "detached" });
  await above().getByText("Verified 1/2").waitFor();
  await expect.poll(async () => (await messages()).at(-1)).toContain("I have looked myself. It doesn't hold: The third one is gone");
  await expect.poll(() => box().getByRole("listitem").allInnerTexts()).toEqual([`${CUT}\nYou have looked yourself`, `${REST}\nThe third one is gone`]);
  expect(await pane().innerText()).toMatch(/Result\s+Doesn't hold\s+Verified at\s+\d\d:\d\d\s+You\s+The third one is gone/);
});

test("the user drops what can't be verified, on the card", { tags: ["DEV-44"] }, async () => {
  await show();
  await card().getByRole("button", { name: "Drop these 2 conditions" }).click();
  await card().waitFor({ state: "detached" });
  await expect.poll(async () => (await messages()).at(-1)).toContain("Drop these 2 conditions");
  // Nothing is left that would have to hold.
  await expect.poll(() => box().innerText()).toMatch(/^Done when\s+Add a condition$/);
});
