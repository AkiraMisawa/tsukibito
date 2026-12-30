import { join } from "node:path";
import { expect, test } from "vitest";
import { message, open, page, person, reply, send, talkTo } from "./browser.ts";
import { addExpert, addGivenFolder } from "./folders.ts";
import { createChat, FIRST, host, post, restartWith, settle } from "./harness.ts";

const pane = () => page.getByRole("complementary", { name: "Threads, tasks and files" });
const file = (name: string) => page.getByRole("complementary", { name, exact: true });
/** What leads to a file in the conversation, by what the user reads there */
const link = (name: string) => page.locator("main .file-name").getByText(name, { exact: true });

test("the names of files in a reply of a project open them", { tags: ["SCREEN-29", "SCREEN-28"] }, async () => {
  const given = addGivenFolder();
  const boxes = given("boxes.csv", "Shelf,Boxes\nWest,4");
  const words = [
    "The result is in `files/report.md`, from [the boxes](boxes.csv). ",
    "`count()` and `files/gone.md` aren't there, nor is [this one](files/gone.md). [Outside](https://wiki.invalid/a.md).",
  ];
  await restartWith({ words });
  const { id } = await (await post("/api/projects", { name: "Move the stock", folders: [join(boxes, "..")] })).json();
  const { projects } = await host.agent;
  const save = (name: string, text: string) => projects.keep(id, { kind: "files", name, content: { text }, replace: false });
  save("report.md", "There are four boxes.");
  await open();
  await person("Move the stock").click();
  await page.getByRole("heading", { name: "Move the stock" }).waitFor();
  await page.locator('input[type="file"]').first().setInputFiles({
    name: "count.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Pears\n12"),
  });
  await send("How many are there?");

  await link("files/report.md").click();
  await pane().getByText("There are four boxes.").waitFor();
  const offer = page.getByTitle("Add to message");
  await offer.waitFor();
  await link("the boxes").click();
  await pane().getByRole("gridcell", { name: "West" }).waitFor();
  // Nothing of this one can be added, nor of the one before any more.
  await offer.waitFor({ state: "detached" });
  await link("count.csv").click();
  await pane().getByRole("gridcell", { name: "12" }).waitFor();
  expect(await reply().locator("a, button").allTextContents()).toEqual(["files/report.md", "the boxes", "Outside"]);

  // Once it is there, it opens, too.
  save("gone.md", "Here it is.");
  await message().fill("And now?");
  await message().press("Enter");
  await link("files/gone.md").first().click();
  await pane().getByText("Here it is.").waitFor();
});

test("a file opens beside a conversation outside of a project", { tags: ["SCREEN-29", "SCREEN-28"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["`count.csv` has the pears. See `knowledge/facts.md`."] });
  await open();
  await talkTo("Stock");
  await page.locator('input[type="file"]').first().setInputFiles({
    name: "count.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Pears\n12"),
  });
  await send("How many are there?");

  // Above the message, and in the reply
  await expect.poll(() => link("count.csv").count()).toBe(2);
  await link("count.csv").last().click();
  await file("count.csv").getByRole("gridcell", { name: "12" }).waitFor();
  await page.keyboard.press("Escape");
  await file("count.csv").waitFor({ state: "detached" });

  await link("knowledge/facts.md").click();
  await page.getByRole("complementary", { name: "knowledge/facts.md" }).getByText("Body of the facts about stock").waitFor();
});

test("Back and Escape lead to the thread in which a file was opened", { tags: ["SCREEN-29", "SCREEN-28"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["It is in `files/report.md`."] });
  const { id: project } = await (await post("/api/projects", { name: "Move the stock" })).json();
  const { projects } = await host.agent;
  projects.keep(project, { kind: "files", name: "report.md", content: { text: "Four boxes" }, replace: false });
  const id = await createChat({ project, expert: "stock" });
  const parts = [{ file: "files/report.md", text: "Four" }];
  expect((await post(`/api/chats/${id}/messages`, { text: "Which ones?", model: FIRST, files: [], parts })).status).toBe(202);
  await settle();
  await open();
  await page.goto(`${page.url().split("#")[0]}#${id}`);

  const inThread = pane().locator(".file-name");
  const back = pane().getByRole("link", { name: "Back" });
  // What the message quotes, and what the reply names
  await inThread.getByText("report.md", { exact: true }).click();
  await pane().getByText("Four boxes").waitFor();
  await back.click();
  await inThread.getByText("files/report.md", { exact: true }).click();
  await pane().getByText("Four boxes").waitFor();
  await page.keyboard.press("Escape");
  await inThread.getByText("files/report.md", { exact: true }).waitFor();

  // Whoever has looked at the list since goes back to it.
  await back.click();
  await pane().getByRole("link", { name: "Files", exact: true }).click();
  // The list of threads leads to the same file.
  const list = pane().getByRole("searchbox", { name: "Find a file" });
  await list.waitFor();
  await pane().getByRole("link", { name: "report.md" }).click();
  await pane().getByText("Four boxes").waitFor();
  await back.click();
  await list.waitFor();
});
