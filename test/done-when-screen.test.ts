import type { Locator } from "playwright-core";
import { expect, test } from "vitest";
import { open, page, reply } from "./browser.ts";
import type { Call, FakeOptions } from "./fake-azure.ts";
import { addExpert, write } from "./folders.ts";
import { FIRST, post, put, restartWith, watchUntil } from "./harness.ts";
import { say } from "./published.ts";

const ATM = "The calibration ends at the money";
const SAME = "The other prices stay the same";
const MONDAY = "It works on Mondays";

const box = () => page.getByRole("region", { name: "Done when" });
const pane = () => page.getByRole("complementary", { name: "Done when" });
const within = (part: Locator) => (name: string) => part.getByRole("button", { name, exact: true });
const field = () => page.getByRole("textbox", { name: "Condition" });
const lines = () => box().getByRole("listitem").allInnerTexts();
const hint = () => box().getByText("hears of your changes with your next message");
const LINES = [`${ATM}\na test that failed before · your request`, `${SAME}\n1,204 prices · idea of Sales`];

const NAMED: Call = {
  name: "name_conditions",
  args: {
    conditions: [
      { what: ATM, how: "a test that failed before", from: "user" },
      { what: SAME, how: "1,204 prices", from: "sales" },
    ],
  },
};
const FINISH: Call = { name: "finish_request", args: { conclusion: "It ends" }, by: "That was all" };

/** Opens the conversation with an expert who has named what has to hold, and returns its id. */
async function begin(options: Partial<FakeOptions> = {}): Promise<string> {
  addExpert("dev", "Developer");
  addExpert("sales", "Sales");
  const repositories = "repositories: [https://forge.invalid/acme/pricer.git]";
  write("projects/move/PROJECT.md", `---\nname: Move the prices\n${repositories}\n---\n`);
  await restartWith({ words: ["ok"], calls: [NAMED, FINISH], ...options });
  const { id } = await (await post("/api/chats", { project: "move", expert: "dev", model: FIRST })).json();
  await post(`/api/chats/${id}/messages`, { text: "It fails at the money", model: FIRST });
  await watchUntil(id, ({ messages }) => messages.some(({ role }) => role === "assistant"));
  await open();
  await page.evaluate((id) => void (location.hash = id), id);
  await box().waitFor();
  return id;
}

test("the user sees what has to hold, and changes it", { tags: ["DEV-39", "DEV-40"] }, async () => {
  const id = await begin();
  await expect.poll(lines).toEqual(LINES);
  const [inBox, inPane] = [within(box()), within(pane())];

  await inBox("Add a condition").click();
  await field().fill(MONDAY);
  await field().press("Enter");
  const added = `${MONDAY}\nDeveloper decides how to verify it · your request`;
  await expect.poll(lines).toEqual([...LINES, added]);
  await hint().waitFor();

  await inBox(ATM).click();
  await expect.poll(() => inBox(ATM).getAttribute("aria-current")).toBe("true");
  await inPane("Rewrite").click();
  await field().fill("It ends for each strike");
  await inPane("Save").click();
  await pane().getByRole("heading", { name: "It ends for each strike" }).waitFor();
  await expect.poll(async () => (await lines())[0]).toBe("It ends for each strike\nDeveloper decides how to verify it · your request");

  await inBox(SAME).click();
  await pane().getByRole("heading", { name: SAME }).waitFor();
  await inPane("Drop this condition").click();
  await pane().waitFor({ state: "detached" });
  await expect.poll(lines).toHaveLength(2);

  // The expert has heard of it with the message.
  await say(id, "Thank you");
  await expect.poll(() => reply().count()).toBe(2);
  await hint().waitFor({ state: "detached" });
});

test("nothing changes any more once the work is done", { tags: ["DEV-40"] }, async () => {
  const id = await begin();
  await say(id, "That was all");
  await within(box())("Add a condition").waitFor({ state: "detached" });
  await within(box())(ATM).click();
  await pane().getByRole("heading", { name: ATM }).waitFor();
  expect(await pane().getByRole("button").allInnerTexts()).toEqual([""]);
  await page.keyboard.press("Escape");
  await pane().waitFor({ state: "detached" });
});

test("a condition that the user hasn't added yet stays, until they give it up", { tags: ["DEV-40", "SCREEN-24"] }, async () => {
  await begin();
  await within(box())(ATM).click();
  await within(box())("Add a condition").click();
  await expect.poll(() => field().evaluate((input) => input === document.activeElement)).toBe(true);
  await field().fill(MONDAY);
  await page.reload();
  await expect.poll(() => field().inputValue()).toBe(MONDAY);

  // Escape is about the field, and not about what stands beside the conversation.
  await within(box())(ATM).click();
  await pane().waitFor();
  await field().press("Escape");
  await within(box())("Add a condition").waitFor();
  expect(await pane().isVisible()).toBe(true);
  await expect.poll(lines).toEqual(LINES);
});

test("what the expert at work hears by itself needs no message", { tags: ["DEV-40"] }, async () => {
  const { promise: until, resolve: release } = Promise.withResolvers<void>();
  const id = await begin({ words: ["It", " ends"], until });
  await within(box())("Add a condition").click();
  await field().fill(MONDAY);
  await within(box())("Add").click();
  await expect.poll(lines).toHaveLength(3);
  expect(await hint().count()).toBe(0);
  release();
  await watchUntil(id, ({ running, conditions }) => !running && !conditions[0]!.changed);
  expect(await hint().count()).toBe(0);
});

test("the conditions move along with whoever takes over", { tags: ["DEV-39"] }, async () => {
  const more = { name: "name_conditions", args: { conditions: [{ what: MONDAY, how: "a run", from: "you" }] }, by: "Go on, Sales" };
  const id = await begin({ calls: [NAMED, more] });
  const { id: next } = await (await put(`/api/chats/${id}/lead`, { expert: "sales" })).json();
  await say(next, "Go on, Sales");
  await page.evaluate((id) => void (location.hash = id), next);
  // They stand there only once, where Sales has named more. The lines would come twice otherwise.
  await expect.poll(lines).toEqual([...LINES, `${MONDAY}\na run · idea of Sales`]);
});
