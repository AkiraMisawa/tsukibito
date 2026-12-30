import { expect, test } from "vitest";
import { open, page, person, reply, send, tab, talkTo } from "./browser.ts";
import { addExpert } from "./folders.ts";
import { post, restartWith, SECOND } from "./harness.ts";

const MANAGER = "Like the manager of an entertainer";
const STOCK = "Instructions for stock";
const SALES = "Instructions for sales";

test("the user has something else begun while an expert works", { tags: ["REQ-10", "REQ-9"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  const { promise: until, resolve: goOn } = Promise.withResolvers<void>();
  const args = { expert: "sales", title: "Look at the sales", message: "Which fruit sold best?", model: "gpt 4.1" };
  await restartWith({
    words: ["Pears ", "did."],
    until,
    calls: [
      { by: STOCK, name: "start_request", args },
      { by: SALES, name: "finish_request", args: { conclusion: "Pears sold best" } },
    ],
  });
  await open();
  await talkTo("Stock");
  await send("Count the pears. And have the sales looked at in a thread of its own, with GPT 4.1");
  const begun = page.getByRole("main").getByRole("link", { name: "Look at the sales" });
  await begun.waitFor();
  goOn();
  // Its answer stands where it was asked for.
  await expect.poll(() => reply().allTextContents()).toEqual(["Pears did.", "Pears did."]);

  await begun.click();
  await page.locator(".topic", { hasText: "Look at the sales · Stock" }).waitFor();
  await page.getByText("Which fruit sold best?").waitFor();
  await expect.poll(() => page.getByRole("combobox", { name: "Model" }).inputValue()).toBe(SECOND);
  await person("tsukibito").click();
  await tab("All requests").click();
  const row = page.getByRole("row", { name: "Look at the sales" });
  await row.getByRole("gridcell", { name: "Another expert" }).waitFor();
});

test("the conversation outside of projects says in which one the work is done", { tags: ["REQ-13"] }, async () => {
  addExpert("stock", "Stock");
  const project = (await (await post("/api/projects", { name: "Move the stock" })).json()).id as string;
  const ask = { by: MANAGER, name: "ask_expert", args: { expert: "stock", title: "Count pears", message: "Count them", project } };
  await restartWith({ words: ["Counted."], calls: [ask] });
  await open();
  await send("How many pears are there?");
  const line = page.getByRole("main").getByRole("paragraph").filter({ has: page.locator(".chat-chip", { hasText: "Count pears" }) });
  await line.getByText("Move the stock").waitFor();
  await line.getByRole("link", { name: "Count pears" }).click();
  await page.getByRole("heading", { name: "Move the stock" }).waitFor();
  await page.getByText("Count them").waitFor();
});
