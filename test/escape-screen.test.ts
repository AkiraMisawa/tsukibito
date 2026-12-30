import { expect, test } from "vitest";
import { writeSpreadsheet } from "../server/spreadsheets.ts";
import { clickPart, message, open, page, person, reply, send, tab } from "./browser.ts";
import { host, post, restartWith } from "./harness.ts";

const pane = () => page.getByRole("complementary", { name: "Threads, tasks and files" });
const button = (name: string) => pane().getByRole("button", { name, exact: true });
const cell = (name: string) => pane().getByRole("gridcell", { name, exact: true });
/** The list of files, which only shows while none of them is open */
const list = () => pane().getByRole("searchbox", { name: "Find a file" });
const choose = (file: string) => pane().getByRole("link", { name: file }).click();

/** Opens the files of a project, whose conversation has something to show beside it, too. */
async function begin(): Promise<void> {
  const calls = [{ name: "web_fetch", args: { url: "https://wiki.invalid/a" } }];
  await restartWith({ words: ["ok"], calls }, { permissions: { mode: "auto" } });
  const { id } = await (await post("/api/projects", { name: "Move the stock" })).json();
  const { projects } = await host.agent;
  const { bytes } = await writeSpreadsheet("Shelf,Boxes\nEast,7");
  const keep = (name: string, content: { text: string } | { bytes: Uint8Array }) =>
    projects.keep(id, { kind: "files", name, content, replace: false });
  keep("report.md", { text: "There are four boxes." });
  keep("count.csv", { text: "Shelf,Boxes\nWest,4\n" });
  keep("stock.xlsx", { bytes });
  await open();
  await person("Move the stock").click();
  await page.getByRole("heading", { name: "Move the stock" }).waitFor();
  await send("How many are there?");
  await reply().waitFor();
  await pane().getByRole("link", { name: "Files", exact: true }).click();
  await list().waitFor();
}

test("Escape closes the file beside a conversation, but first what has opened after it", { tags: ["SCREEN-27"] }, async () => {
  await begin();
  await choose("report.md");
  await pane().getByText("There are four boxes.").waitFor();
  await page.getByRole("button", { name: "Automatic mode", exact: true }).click();
  const checks = page.getByRole("complementary", { name: "Checked automatically" });
  await checks.waitFor();
  await page.keyboard.press("Escape");
  await checks.waitFor({ state: "detached" });
  await pane().getByText("There are four boxes.").waitFor();
  await message().press("Escape");
  await list().waitFor();

  // A table has the keyboard while the user selects its cells.
  await choose("count.csv");
  await cell("4").waitFor();
  await pane().getByRole("grid").focus();
  await page.keyboard.press("Escape");
  await list().waitFor();
});

test("a field and a spreadsheet keep Escape for themselves", { tags: ["SCREEN-27"] }, async () => {
  await begin();
  await choose("report.md");
  await button("Rewrite").first().click();
  const field = pane().getByRole("textbox");
  await field.fill("There are five boxes.");
  await field.press("Escape");
  await button("Save").click();
  await pane().getByText("There are five boxes.").waitFor();
  await page.keyboard.press("Escape");
  await list().waitFor();

  await choose("stock.xlsx");
  await clickPart(cell("7"));
  await page.keyboard.type("8");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.type("9");
  await page.keyboard.press("Enter");
  await cell("9").waitFor();
  await message().press("Escape");
  await list().waitFor();
});

test("Escape closes a task, except in its fields", { tags: ["SCREEN-27"] }, async () => {
  const nothing = { asker: "", due: null, dueTime: null, start: null, day: null, project: null };
  await post("/api/tasks", { title: "Count the pears", minutes: 60, source: "", ...nothing });
  await open();
  await tab("Tasks").click();
  const task = page.getByRole("complementary", { name: "Task" });
  await page.getByRole("main").getByRole("link", { name: "Count the pears" }).click();
  await task.getByRole("textbox").first().press("Escape");
  await task.getByRole("heading", { name: "Count the pears" }).click();
  expect(await task.count()).toBe(1);
  await page.keyboard.press("Escape");
  await task.waitFor({ state: "detached" });
});
