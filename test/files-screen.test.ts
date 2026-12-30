import { rmSync, utimesSync } from "node:fs";
import { dirname } from "node:path";
import { expect, test } from "vitest";
import type { Project, ProjectDraft, ProjectFile } from "../shared/projects.ts";
import { givenLink } from "../web/place.ts";
import { message, open, page, paste, person, readyToSend } from "./browser.ts";
import { dragFiles } from "./dragging.ts";
import { addExpert, addGivenFolder, write } from "./folders.ts";
import { get, host, post } from "./harness.ts";

const BOXES = "Shelf,Boxes\nWest,4";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const pane = () => page.getByRole("complementary", { name: "Threads, tasks and files" });
const rows = () => pane().locator(".stored");
const names = () => rows().locator("b").allTextContents();
const row = (name: string) => rows().filter({ has: page.getByText(name, { exact: true }) });
const button = (name: string) => pane().getByRole("button", { name, exact: true });
const copyZone = () => pane().locator(".drop-area > div", { hasText: "Put in a copy" });
const search = () => pane().getByRole("searchbox", { name: "Find a file" });
const readProject = async () => (await get<Project[]>("/api/projects"))[0]!;
const readFiles = async (id: string) =>
  (await get<ProjectFile[]>(`/api/projects/${id}/files`)).map(({ file, version }) => `${file} ${version}`);

const parts = () => pane().locator("[data-line] span[style]");
/** What has a colour of its own in the code that is open */
const coloured = () =>
  parts().evaluateAll((all) =>
    all
      .filter((part) => getComputedStyle(part).color !== getComputedStyle(part.closest("[data-line]")!).color)
      .map((part) => part.textContent!.trim()),
  );

/** Picks something from the menu of a row. */
async function pick(name: string, ...items: string[]) {
  await button(`Menu of "${name}"`).click();
  for (const item of items) await pane().getByRole("button", { name: item, exact: true }).click();
}

/** Makes a project and opens its files. */
async function begin(draft: Partial<ProjectDraft> = {}, prepare = (_: string) => {}): Promise<string> {
  const { id } = await (await post("/api/projects", { name: "Move the stock", ...draft })).json();
  prepare(id);
  await open();
  await person("Move the stock").click();
  await pane().getByRole("link", { name: "Files", exact: true }).click();
  await search().waitFor();
  return id;
}

test("files are dropped on the list, and one click undoes that", { tags: ["PROJ-46", "PROJ-47"] }, async () => {
  const given = addGivenFolder();
  const [boxes, pears] = [given("boxes.csv", BOXES), given("pears.csv", "Pears\n12")];
  const id = await begin();
  await pane().getByText("Drop files or folders here").waitFor();

  const one = await dragFiles(page, [boxes]);
  await one.over(search());
  // The browser doesn't tell where the file is.
  await pane().getByText("The browser doesn't say where it is").waitFor();
  // What Chrome tells of a drag that leaves the window
  await copyZone().dispatchEvent("dragleave", { relatedTarget: null });
  await copyZone().waitFor({ state: "hidden" });
  await one.over(search());
  await copyZone().waitFor();
  await page.mouse.move(5, 5);
  await copyZone().waitFor({ state: "hidden" });
  await one.over(search());
  // Wherever the user drops it on the tab
  await one.drop(pane().getByRole("link", { name: "Files", exact: true }));
  await pane().getByText('A copy of "boxes.csv" is in the project now.').waitFor();
  expect(await names()).toEqual(["boxes.csv"]);
  // The conversation beside it has nothing to do with that.
  expect(await page.locator(".composer .file").count()).toBe(0);

  const both = await dragFiles(page, [boxes, pears]);
  await both.over(search());
  await both.drop(copyZone());
  await pane().getByText("1 file was copied. The project had 1 of them already.").waitFor();
  expect(await names()).toEqual(["pears.csv", "boxes.csv"]);
  await button("Undo").click();
  await pane().getByText("Undone.").waitFor();
  expect(await names()).toEqual(["boxes.csv"]);
  expect(await button("Undo").count()).toBe(0);

  given("boxes.csv", "Shelf,Boxes\nWest,5");
  await one.over(search());
  await one.drop(copyZone());
  await pane().getByText('"boxes.csv" has a version 2 now.').waitFor();
  expect(await readFiles(id)).toEqual(["files/boxes.csv 2"]);
  await button("Undo").click();
  await expect.poll(() => readFiles(id)).toEqual(["files/boxes.csv 1"]);
});

test("a folder that is dropped in a browser needs its path", { tags: ["PROJ-46"] }, async () => {
  const folder = dirname(addGivenFolder()("boxes.csv", BOXES));
  await begin();
  const drag = await dragFiles(page, [folder]);
  await drag.over(search());
  await drag.drop(copyZone());
  await pane().getByText(/The browser doesn't say where "given-.*" is\. Write its path\./).waitFor();
  const path = pane().getByRole("textbox", { name: "The whole path" });
  await path.fill(folder);
  await button("Use").click();
  await pane().getByText(`Used where it is: ${folder}`).waitFor();
  await pane().getByText("Write its path").waitFor({ state: "detached" });
  expect((await readProject()).folders).toEqual([folder]);
  // Nobody has it twice.
  await button("Add").click();
  await path.fill(folder);
  await path.press("Enter");
  await pane().getByText(`"${folder}" is used already.`).waitFor();
  expect((await readProject()).folders).toEqual([folder]);
});

test("what the user adds while the app is still at the one before waits for it", { tags: ["PROJ-46"] }, async () => {
  const folders = [dirname(addGivenFolder()("boxes.csv", BOXES)), dirname(addGivenFolder()("pears.csv", "12"))];
  await begin();
  const { promise: isSecondThere, resolve: goOn } = Promise.withResolvers<void>();
  const address = /\/api\/projects\/[^/]+$/;
  await page.route(address, async (route) => {
    if (route.request().method() !== "GET") await isSecondThere;
    await route.continue();
  });
  await button("Add").click();
  const path = pane().getByRole("textbox", { name: "The whole path" });
  for (const folder of folders) {
    await path.fill(folder);
    await path.press("Enter");
    await expect.poll(() => path.inputValue()).toBe("");
  }
  goOn();
  await pane().getByText(`Used where it is: ${folders[1]}`).waitFor();
  expect((await readProject()).folders).toEqual(folders);
});

test("files are chosen instead, and the reason is shown if one can't be copied", { tags: ["PROJ-46"] }, async () => {
  const given = addGivenFolder();
  const files = [given("boxes.csv", BOXES), given("credentials.json", "{}"), given("pears.csv", "12")];
  const id = await begin();
  await button("Add").click();
  await pane().locator("input[type=file]").setInputFiles(files);
  await pane().getByRole("alert").getByText("credentials.json usually holds secrets").waitFor();
  // What came before it is there, and can be undone.
  await pane().getByText('A copy of "boxes.csv" is in the project now.').waitFor();
  expect(await readFiles(id)).toEqual(["files/boxes.csv 1"]);
  await button("Undo").click();
  await pane().getByText("Undone.").waitFor();
  expect(await pane().getByRole("alert").count()).toBe(0);
  expect(await readFiles(id)).toEqual([]);
});

test("the list is searched and put in order", { tags: ["PROJ-48"] }, async () => {
  addExpert("stock", "Stock keeper");
  const given = addGivenFolder();
  const folder = dirname(given("a.csv", ""));
  const { projects } = await host.agent;
  await begin({ folders: [folder] }, (id) => {
    const keep = (name: string, more = {}) =>
      projects.keep(id, { kind: "files", name, content: { text: `# ${name}` }, replace: false, ...more });
    keep("file 10.txt", { expert: "stock" });
    keep("file 9.txt");
    projects.keep(id, { kind: "memory", name: "limit.md", content: { text: "# At most 9 boxes" }, replace: false });
  });
  const place = folder.split(/[\\/]/).at(-1)!;
  await rows().nth(2).waitFor();
  await pane().getByRole("combobox", { name: "Order" }).selectOption("By name");
  expect(await names()).toEqual([place, "file 9.txt", "file 10.txt"]);
  await search().fill("KEEPER");
  await expect.poll(names).toEqual(["file 10.txt"]);
  await search().fill("9");
  await expect.poll(async () => (await names()).includes("file 10.txt")).toBe(false);
  expect(await names()).toContain("file 9.txt");
  await pane().getByRole("link", { name: "At most 9 boxes" }).waitFor();
  await search().fill("nowhere");
  await pane().getByText("No file matches.").waitFor();

  // It stays as it is while the user reads a file.
  await search().fill("keeper");
  await row("file 10.txt").getByRole("link").click();
  await pane().getByRole("link", { name: "Back" }).click();
  await expect.poll(names).toEqual(["file 10.txt"]);
  expect(await search().inputValue()).toBe("keeper");
});

test("the list says what can't be opened and which originals have changed", { tags: ["PROJ-47", "PROJ-48"] }, async () => {
  const given = addGivenFolder();
  const path = given("boxes.csv", BOXES);
  const away = `${dirname(path)}/away`;
  const id = await begin({ folders: [path, away] });
  await row("away").getByText("Can't be opened now").waitFor();
  await pick("boxes.csv", "Put in a copy");
  await pane().getByText('A copy of "boxes.csv" is in the project now.').waitFor();
  given("boxes.csv", "Shelf,Boxes\nWest,5");
  await pane().getByText("The original has changed").waitFor();
  // The file that is used in place has the same name.
  await rows().last().getByRole("button", { name: "Menu of" }).click();
  await pane().getByRole("button", { name: "Read the original again" }).click();
  await pane().getByText('"boxes.csv" has a version 2 now.').waitFor();
  await pane().getByText("The original has changed").waitFor({ state: "detached" });
  expect((await host.agent).projects.read(id, "files/boxes.csv")).toBe("Shelf,Boxes\nWest,5");

  await pick("away", "Stop using it");
  await pane().getByText(`"${away}" is no longer used.`).waitFor();
  expect((await readProject()).folders).toEqual([path]);
  await button("Undo").click();
  await row("away").waitFor();
  expect((await readProject()).folders).toEqual([path, away]);

  await rows().last().getByRole("button", { name: "Menu of" }).click();
  await pane().getByRole("button", { name: "Delete" }).click();
  await pane().getByText("This can't be undone.").waitFor();
  await pane().getByRole("button", { name: "Delete" }).click();
  await expect.poll(names).toEqual(["boxes.csv", "away"]);
  expect(await readFiles(id)).toEqual([]);
});

test("the user looks into a folder that the project uses in place", { tags: ["PROJ-49"] }, async () => {
  const given = addGivenFolder();
  const table = given("boxes.csv", BOXES);
  given("notes.md", "# Old shelves\n\nThey hold [more](boxes.csv).");
  given("picture.bin", Buffer.from([0, 1, 2, 255]));
  const id = await begin({ folders: [dirname(table)] });
  await rows().getByRole("link").click();
  await expect.poll(names).toEqual(["picture.bin", "notes.md", "boxes.csv"]);
  await row("notes.md").getByRole("link").click();
  await pane().getByRole("heading", { name: "Old shelves" }).waitFor();
  // The user changes it in another program and comes back.
  given("notes.md", "# New shelves");
  await page.evaluate(() => dispatchEvent(new Event("focus")));
  await pane().getByRole("heading", { name: "New shelves" }).waitFor();
  await pane().getByRole("link", { name: "The folder above" }).click();
  await row("picture.bin").getByRole("link").click();
  await pane().getByText("can't show this kind of file here").waitFor();
  await pane().getByRole("link", { name: "The folder above" }).click();
  await row("boxes.csv").getByRole("link").click();
  await pane().getByRole("gridcell", { name: "West" }).waitFor();

  await button("Put in a copy").click();
  // It is one of the files of the project now.
  await pane().getByText("This is a copy of").waitFor();
  expect(await readFiles(id)).toEqual(["files/boxes.csv 1"]);
  await page.goBack();
  await pane().getByRole("gridcell", { name: "West" }).waitFor();
  rmSync(table);
  await button("Put in a copy").click();
  await pane().getByRole("alert").getByText("isn't there now").waitFor();
  await page.evaluate(() => dispatchEvent(new Event("focus")));
  await pane().locator(".notice:not(.error)").getByText("isn't there now").waitFor();
});

test("code has numbers and colours wherever the project has it", { tags: ["PROJ-65", "PROJ-49"] }, async () => {
  const CODE = "def count(boxes):\n    # All of them\n\n    return sum(boxes)\n";
  const given = addGivenFolder();
  const id = await begin({ folders: [dirname(given("count.py", CODE))] });
  const { projects } = await host.agent;
  projects.keep(id, { kind: "files", name: "add.py", content: { text: CODE.replaceAll("count", "add") }, replace: false });
  const numbers = () => pane().locator("[data-column-number]").allInnerTexts();
  const back = () => pane().getByRole("link", { name: "Back" }).click();

  await rows().getByRole("link", { name: /^given-/ }).click();
  await row("count.py").getByRole("link").click();
  await expect.poll(coloured).toEqual(expect.arrayContaining(["def", "count", "# All of them", "return", "sum"]));
  expect((await numbers()).slice(0, 4)).toEqual(["1", "2", "3", "4"]);
  await back();

  await page.locator(".composer input[type=file]").setInputFiles({ name: "sent.py", mimeType: "", buffer: Buffer.from(CODE) });
  await message().fill("Is it right?");
  await readyToSend();
  await message().press("Enter");
  // Until then, the page still goes to the new conversation.
  await page.getByRole("main").getByText("Certainly", { exact: true }).waitFor();
  await page.evaluate((to) => void (location.hash = to), `project/${id}/files`);
  await search().fill("sent.py");
  await row("sent.py").getByRole("link").click();
  await expect.poll(coloured).toEqual(expect.arrayContaining(["def", "return"]));
  await back();
  await search().fill("");

  await row("add.py").getByRole("link").click();
  await expect.poll(coloured).toEqual(expect.arrayContaining(["def", "return"]));
  await parts().getByText("add", { exact: true }).dblclick();
  const offer = page.getByTitle("Add to message");
  await expect.poll(() => offer.innerText()).toContain("add.py: add");
  await message().click();
  // The browser forgets what was marked, but the user still sees it.
  const marked = () => page.evaluate(() => [...(CSS.highlights.get("offered") ?? [])].map(String));
  expect(await marked()).toEqual(["add"]);
  await offer.click();
  await expect.poll(() => page.locator(".composer .file").allInnerTexts()).toEqual([expect.stringContaining("add.py: add")]);

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await button("Copy as shown").click();
  await button("Copied").waitFor();
  const { html, text } = await paste();
  expect(text).toBe(CODE.replaceAll("count", "add"));
  expect(html).toMatch(/<pre [^>]*>def add\(boxes\):\n {4}# All of them\n\n {4}return sum\(boxes\)\n<\/pre>/);
});

test("code has the colours that fit the name of its file", { tags: ["PROJ-65"] }, async () => {
  const given = addGivenFolder();
  const solution = `# Visual Studio Version 17
VisualStudioVersion = 17.8.1
Project("{9A19}") = "Stock", "Stock.csproj", "{0B5E}"
EndProject
Global
\tGlobalSection(SolutionProperties) = preSolution
\t\tHideSolutionNode = FALSE
\tEndGlobalSection
EndGlobal
`;
  /** What each has, and which parts of it stand out there. The library takes some of the names for another language. */
  const files: [name: string, text: string, parts: string[]][] = [
    ["Stock.csproj", "<Project>\n  <!-- Newest -->\n</Project>\n", ["Project", "<!-- Newest -->"]],
    ["Stock.sln", solution, ["# Visual Studio Version 17", "17.8.1", "Project", '"Stock"', "SolutionProperties", "FALSE", "EndGlobal"]],
    ["Page.razor", "@code {\n  private int boxes;\n}\n", ["private", "int"]],
    ["count.m", "function n = count(boxes)\n  % All of them\n  n = sum(boxes);\nend\n", ["function", "% All of them"]],
    ["Boxes.cls", "Private Sub Count()\n  ' All of them\nEnd Sub\n", ["Private Sub", "' All of them"]],
    ["count.ipynb", '{ "cells": [], "nbformat": 4 }\n', ["4"]],
  ];
  const paths = files.map(([name, text]) => given(name, text));
  const id = await begin({ folders: [dirname(paths[0]!)] });
  for (const [index, [name, , parts]] of files.entries()) {
    await page.evaluate((to) => void (location.hash = to), givenLink(id, paths[index]!));
    await expect.poll(coloured, { message: name }).toEqual(expect.arrayContaining(parts));
  }
});

test("the user pins files by a button or by dragging them", { tags: ["PROJ-51"] }, async () => {
  const id = await begin({}, (id) => {
    for (let i = 10; i < 22; i++) {
      const time = new Date(Date.UTC(2026, 11, 1, 24 - i));
      utimesSync(write(`projects/${id}/files/${i}.csv`, `${i}`), time, time);
    }
  });
  const sections = () => pane().locator("section");
  const inSection = (heading: string) => sections().filter({ has: page.getByRole("heading", { name: heading, exact: true }) });
  const pins = () => inSection("Pinned").locator(".stored b").allTextContents();
  const order = () => inSection("Files").locator("li").evaluateAll((all) => all.findIndex(({ className }) => className.includes("until")));
  await inSection("Pinned").getByText("Drag a file here, or press its pin.").waitFor();
  // Nobody is told of the two oldest.
  expect(await order()).toBe(10);

  await button('Pin "21.csv"').click();
  await expect.poll(pins).toEqual(["21.csv"]);
  expect(await order()).toBe(10);
  // One at the top, because Playwright would scroll while it holds one from below.
  await row("10.csv").dragTo(inSection("Pinned"));
  await expect.poll(pins).toEqual(["10.csv", "21.csv"]);
  expect(await order()).toBe(-1);
  // A search finds them among the others.
  await search().fill("2");
  await inSection("Pinned").waitFor({ state: "detached" });
  expect(await names()).toEqual(["12.csv", "20.csv", "21.csv"]);
  await search().fill("");

  await row("10.csv").dragTo(inSection("Files").getByRole("heading"));
  await expect.poll(pins).toEqual(["21.csv"]);
  await row("21.csv").getByRole("link").click();
  await pane().getByRole("button", { name: "Unpin", exact: true }).click();
  await pane().getByRole("button", { name: "Pin", exact: true }).waitFor();
  await page.goBack();
  await inSection("Pinned").getByText("Drag a file here, or press its pin.").waitFor();

  // It may be gone by then.
  await page.route("**/pins", async (route) => {
    await (await host.agent).projects.remove(id, "files/10.csv");
    await route.continue();
  });
  await button('Pin "10.csv"').click();
  await pane().getByRole("alert").waitFor();
});

test("the user sees how much room a project takes, and makes some", { tags: ["PROJ-53"] }, async () => {
  const id = await begin();
  await pane().getByText("Storage 0 kB").waitFor();
  const { projects } = await host.agent;
  const save = (name: string, size: number) =>
    projects.keep(id, { kind: "files", name, content: { text: "a".repeat(size) }, replace: true });
  save("boxes.txt", 1_200_000);
  save("boxes.txt", 2_000);
  // What is saved in the same millisecond has no order.
  await expect.poll(names).toEqual(["boxes.txt"]);
  save("pears.txt", 5_000);
  await expect.poll(names).toEqual(["pears.txt", "boxes.txt"]);
  await pane().getByLabel("Order").selectOption("Largest first");
  await expect.poll(names).toEqual(["boxes.txt", "pears.txt"]);
  // It comes first, because a narrow row cuts off the end.
  await row("boxes.txt").getByText(/^1\.2 MB · .*Version 2$/).waitFor();

  await pane().getByRole("button", { name: "Storage 1.2 MB" }).click();
  const parts = () => pane().locator(".storage li").allInnerTexts();
  const lines = async () => (await parts()).map((text) => text.replace(/\s+/g, " "));
  expect(await lines()).toEqual([
    "The files as they are now 7 kB",
    "1 earlier version Clean up 1.2 MB",
    "Attached to messages 0 kB",
  ]);
  await button("Clean up").click();
  await pane().getByText("nobody can bring back what they held before").waitFor();
  await button("Cancel").click();
  await button("Clean up").click();
  await button("Delete 1.2 MB").click();
  await pane().getByText("The earlier versions are deleted.").waitFor();
  expect(await lines()).toEqual(["The files as they are now 7 kB", "0 earlier versions 0 kB", "Attached to messages 0 kB"]);
  expect(await names()).toEqual(["pears.txt", "boxes.txt"]);

  // There is nothing to compare it with any more.
  await row("boxes.txt").getByRole("link").click();
  await pane().getByRole("button", { name: "Rewrite", exact: true }).first().waitFor();
  expect(await pane().getByText("What changed").count()).toBe(0);
  expect((await readFiles(id)).toSorted()).toEqual(["files/boxes.txt 2", "files/pears.txt 1"]);
});

test("the user changes the rules above the files", { tags: ["PROJ-52"] }, async () => {
  const id = await begin({ instructions: "Count twice" });
  const rules = () => pane().locator(".rules .order");
  const field = () => pane().getByRole("textbox", { name: "Rules" });
  const read = async () => (await readProject()).instructions;
  await button("Change").click();
  await field().fill("Count twice\nAsk before you order");
  // It stays while the user looks at something else.
  await pane().getByRole("link", { name: "Threads", exact: true }).click();
  await search().waitFor({ state: "detached" });
  await pane().getByRole("link", { name: "Files", exact: true }).click();
  expect(await field().inputValue()).toBe("Count twice\nAsk before you order");
  await button("Save").click();
  await pane().getByText("The rules are changed. Everybody gets them with the next message.").waitFor();
  expect(await rules().textContent()).toBe("Count twice\nAsk before you order");
  expect(await read()).toBe("Count twice\nAsk before you order");
  await button("Undo").click();
  await pane().getByText("Undone.").waitFor();
  expect(await read()).toBe("Count twice");

  await button("Change").click();
  await field().fill("Count once");
  (await host.agent).projects.change(id, { instructions: "Count three times" });
  await pane().getByText("This has changed since you began, so it can't be saved.").waitFor();
  await button("Save").click();
  await button("Cancel").click();
  await expect.poll(() => rules().textContent()).toBe("Count three times");
  expect(await read()).toBe("Count three times");
});

test("what is attached to a message is put into the project", { tags: ["PROJ-47"] }, async () => {
  const id = await begin();
  const file = { name: "count.txt", mimeType: "text/plain", buffer: Buffer.from("96 boxes") };
  await page.locator(".composer input[type=file]").setInputFiles(file);
  await message().fill("Read this");
  await readyToSend();
  await message().press("Enter");
  await page.getByRole("button", { name: 'Keep "count.txt" in the project' }).click();
  await page.getByRole("main").getByRole("link", { name: "Kept in the project" }).click();
  await pane().getByText("96 boxes").waitFor();
  expect(await readFiles(id)).toEqual(["files/count.txt 1"]);
});

test("what is attached to messages is at the end of the list", { tags: ["PROJ-54", "PROJ-47", "PROJ-53"] }, async () => {
  const send = async (text: string, name: string, content: Buffer) => {
    await page.locator(".composer input[type=file]").setInputFiles({ name, mimeType: "", buffer: content });
    await message().fill(text);
    await readyToSend();
    await message().press("Enter");
    // Until then, the page still goes to the new conversation.
    await page.getByRole("main").getByText("Certainly", { exact: true }).waitFor();
  };
  const id = await begin();
  const go = (view: string) => page.evaluate((to) => void (location.hash = to), `project/${id}/${view}`);
  const group = pane().locator("details");
  expect(await group.count()).toBe(0);
  await send("Look at the shelf", "shelf.png", PNG);
  await go("new");
  await page.getByRole("main").getByText("Certainly").waitFor({ state: "detached" });
  await send("Count the boxes", "count.csv", Buffer.from(BOXES));
  await go("files");

  // Closed, until the user opens it or a search finds something in it.
  await group.getByText("From your messages (2)").waitFor();
  expect(await names()).toEqual(["count.csv", "shelf.png"]);
  expect(await row("shelf.png").isVisible()).toBe(false);
  await search().fill("look at shelf");
  await row("shelf.png").getByText(" · Look at the shelf").waitFor();
  expect(await names()).toEqual(["shelf.png"]);
  await search().fill("pears");
  await pane().getByText("No file matches.").waitFor();
  await search().fill("");
  await expect.poll(names).toHaveLength(2);
  await expect.poll(() => row("shelf.png").isVisible()).toBe(false);

  // It opens beside the conversation, from where the user finds the one that it came with.
  await group.getByText("From your messages (2)").click();
  await row("shelf.png").getByRole("link").click();
  const picture = pane().getByRole("img", { name: "shelf.png" });
  await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);
  await pane().getByRole("link", { name: "See where it comes from" }).click();
  await page.getByRole("main").getByText("Look at the shelf").first().waitFor();
  await go("files");
  await row("count.csv").getByRole("link").click();
  await pane().getByRole("gridcell", { name: "West" }).waitFor();
  await pane().getByRole("link", { name: "Back" }).click();

  // The group is still open, and keeps to the order.
  await pane().getByLabel("Order").selectOption("Largest first");
  await expect.poll(names).toEqual(["shelf.png", "count.csv"]);
  await row("shelf.png").getByText(/^1 kB · .* · Look at the shelf$/).waitFor();

  // What the user keeps is among the files, too, and can be taken back.
  await pick("shelf.png", "Keep in the project");
  await pane().getByText('A copy of "shelf.png" is in the project now.').waitFor();
  expect(await readFiles(id)).toEqual(["files/shelf.png 1"]);
  await button("Undo").click();
  await pane().getByText("Undone.").waitFor();
  expect(await readFiles(id)).toEqual([]);
  await row("count.csv").getByRole("link").click();
  await button("Keep in the project").click();
  await pane().getByRole("button", { name: "Rewrite", exact: true }).waitFor();
  expect(await readFiles(id)).toEqual(["files/count.csv 1"]);
});

test("nothing is added to a project with a mistake in its file, but its files are there", { tags: ["PROJ-9", "PROJ-46"] }, async () => {
  const id = await begin();
  write(`projects/${id}/files/note.txt`, "Only text");
  await row("note.txt").waitFor();
  write(`projects/${id}/PROJECT.md`, "---\nname: Move the stock\nexperts: 3\n---\n");
  await button("Add").waitFor({ state: "detached" });
  await row("note.txt").getByRole("link").click();
  await pane().getByText("Only text").waitFor();
});
