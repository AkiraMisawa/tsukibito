import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { ChatSummary } from "../shared/chat.ts";
import type { Project, ProjectDraft } from "../shared/projects.ts";
import type { SettingsView } from "../shared/settings.ts";
import {
  card,
  cells,
  message,
  open,
  page,
  person,
  readyToSend,
  reply,
  send,
  tab,
  talkTo,
  watchNotifications,
} from "./browser.ts";
import { ahead } from "./conditions.ts";
import type { Call } from "./fake-azure.ts";
import { addExpert, write } from "./folders.ts";
import { azure, FIRST, get, home, patch, post, restartWith, SECOND, settle } from "./harness.ts";

const STOCK = "Instructions for stock";

/** What stands beside the conversation */
const pane = () => page.getByRole("complementary", { name: "Threads, tasks and files" });
const heading = (name: string) => page.getByRole("heading", { name, exact: true });
const ask = (title: string, expert = "stock"): Call => ({
  by: "ask_expert",
  name: "ask_expert",
  args: { expert, title, message: `Please: ${title}` },
});
const keep = (by: string, args: object): Call => ({ by, name: "save_to_project", args });
const learn = (): Call => {
  const path = join(home, "experts", "stock", "knowledge", "pears.md");
  return { by: STOCK, name: "create", args: { path, file_text: "Counted in bags" } };
};

async function addProject(draft: Partial<ProjectDraft> = {}): Promise<string> {
  const response = await post("/api/projects", { name: "Move the stock", ...draft });
  return (await response.json()).id;
}

/** What is typed before the page is there would be lost. */
async function goTo(name: string): Promise<void> {
  await person(name).click();
  await heading(name).waitFor();
}

const settingsPart = (name: string) =>
  page.getByRole("navigation", { name: "Parts of the settings" }).getByRole("link", { name });

const readProject = async () => (await get<Project[]>("/api/projects"))[0]!;

test(
  "a request is made, answered, and read on the page of its project",
  { tags: ["PROJ-1", "PROJ-2", "PROJ-6", "PROJ-10", "PROJ-11"] },
  async () => {
    addExpert("stock", "Stock");
    addExpert("sales", "Sales");
    const table = { kind: "files", name: "count.csv", content: "Shelf,Boxes\nWest,4\nEast,12\n" };
    const finish = { by: STOCK, name: "finish_request", args: { conclusion: "It is 16" } };
    const calls = [ask("Count"), learn(), keep(STOCK, table), finish];
    await restartWith({ words: ["Sixteen ", "boxes"], calls });
    await open();
    await person("Create a project").click();
    // Without a name there is nothing to create.
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByRole("textbox", { name: "Name" }).fill("Move the stock");
    await page.getByRole("textbox", { name: "Goal" }).fill("Empty by March");
    await page.getByRole("checkbox", { name: /Stock/ }).check();
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await heading("Move the stock").waitFor();
    expect(await readProject()).toMatchObject({ goal: "Empty by March", experts: ["stock"] });

    await pane().getByText("No threads yet").waitFor();
    await page.getByText('What comes first for "Empty by March"?').waitFor();
    await send("How many are there?");
    await page.getByRole("main").getByRole("region", { name: "Question" }).waitFor();
    await page.getByText("0 of up to 3 requests in progress").waitFor();
    await pane().getByRole("heading", { name: "Needs you 1" }).waitFor();
    expect(await person("Move the stock").textContent()).toContain("Needs you");

    // An open request asks its question there, and not a second time in the conversation.
    await pane().getByRole("link", { name: "Count" }).click();
    await pane().getByRole("region", { name: "Question" }).waitFor();
    await expect.poll(() => card().count()).toBe(1);

    // The start page says which project it is.
    await person("tsukibito").click();
    await page.getByRole("main").getByRole("listitem").filter({ hasText: "Move the stock · " }).waitFor();
    await tab("All requests").click();
    await expect.poll(cells).toContain("Move the stock");
    await page.getByRole("main").getByRole("link", { name: "Count" }).click();

    await pane().getByRole("button", { name: "Allow once" }).click();
    await pane().getByText("Sixteen boxes").waitFor();
    await pane().getByRole("link", { name: "count.csv" }).click();
    const shown = () => pane().getByRole("gridcell").allTextContents();
    await expect.poll(shown).toEqual(["West", "4", "East", "12"]);
    await pane().getByText("Stock, ").waitFor();
    const saved = page.waitForEvent("download");
    await pane().getByRole("link", { name: "Save a copy" }).click();
    const copy = await saved;
    expect(copy.suggestedFilename()).toBe("count.csv");
    expect(readFileSync(await copy.path(), "utf8")).toBe(table.content);
    await pane().getByRole("link", { name: "See where it comes from" }).click();
    await pane().getByText("Please: Count").waitFor();
    await pane().getByRole("link", { name: "Back" }).click();
    await pane().getByRole("heading", { name: "Done 1" }).waitFor();
  },
);

test(
  "a project can have several conversations",
  { tags: ["PROJ-2", "PROJ-10", "SCREEN-4"] },
  async () => {
    addExpert("stock", "Stock");
    addExpert("sales", "Sales");
    const calls = [ask("Count"), ask("Sell", "sales")];
    await restartWith({ words: ["Certainly"], calls, delayMs: 100 });
    await addProject();
    await open();
    await goTo("Move the stock");
    await send("First things first");
    await pane().getByRole("heading", { name: "Needs you 2" }).waitFor();
    await page.getByRole("link", { name: "New conversation" }).click();
    await page.getByText("What comes first for").waitFor();
    // Looking at the files doesn't leave the new conversation.
    await message().fill("Second");
    await pane().getByRole("link", { name: "Files" }).click();
    await pane().getByText("Nothing yet. Drop files or folders here.").waitFor();
    expect(await message().inputValue()).toBe("Second");
    await readyToSend();
    await message().press("Enter");
    await reply().getByText("Certainly").waitFor();
    await pane().getByText("Earlier conversations (1)").click();
    await pane().getByRole("link", { name: "First things first" }).click();
    await page.getByRole("main").getByText("First things first").waitFor();

    // It comes back when the user has been elsewhere, and the experts have none of it.
    await talkTo("Stock");
    await tab("Settings").click();
    await goTo("Move the stock");
    await page.getByRole("main").getByText("First things first").waitFor();

    // A file goes to the conversation that it is dropped on.
    await pane().getByRole("link", { name: "Sell" }).click();
    await pane().getByRole("textbox", { name: "Message" }).waitFor();
    const drop = (target: string) =>
      page.locator(target).evaluate((element) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(["x"], "list.txt"));
        element.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
      });
    await drop(".pane");
    await pane().getByText("list.txt").waitFor();
    expect(await page.locator(".composer .file").count()).toBe(1);

    await pane().getByRole("button", { name: "Delete" }).click();
    await pane().getByRole("button", { name: "Delete" }).click();
    await pane().getByRole("heading", { name: "Needs you 1" }).waitFor();
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByText("What comes first for").waitFor();
    await expect.poll(async () => (await get<unknown[]>("/api/chats")).length).toBe(2);
  },
);

test("a project needs no experts", { tags: ["PROJ-18"] }, async () => {
  const itself = "You do one request that fits none of them";
  const count: Call = {
    ...{ by: "ask_expert", name: "ask_expert" },
    args: { title: "Count", message: "Please count" },
  };
  const finish: Call = { by: itself, name: "finish_request", args: { conclusion: "It is 16" } };
  await restartWith({ words: ["Sixteen ", "boxes"], calls: [count, finish] });
  await addProject();
  await open();
  await goTo("Move the stock");
  await send("How many are there?");
  await pane().getByRole("heading", { name: "To look at 1" }).waitFor();
  await pane().getByText("It is 16").waitFor();
  await pane().getByRole("link", { name: "Count" }).click();
  await pane().getByText("Sixteen boxes").waitFor();
  await pane().getByPlaceholder("Ask tsukibito").waitFor();
  await pane().locator(".topic").getByText("tsukibito", { exact: true }).waitFor();
  // Its page has the conversations with the user, and this isn't one.
  await person("tsukibito").click();
  await tab("All requests").waitFor();
  expect(await page.getByRole("main").getByRole("link", { name: "Count" }).count()).toBe(0);
});

test(
  "the user looks after the files and the memory of a project",
  { tags: ["PROJ-6", "PROJ-7"] },
  async () => {
    const id = await addProject();
    const folder = `projects/${id}`;
    write(`${folder}/memory/limit.md`, "# At most 5 boxes\n\nSee [why](shelves.md)");
    write(`${folder}/memory/shelves.md`, "# Shelves\n\nThey are old. [Read on](https://a.invalid/)");
    write(`${folder}/files/note.txt`, "Only text");
    write(`${folder}/files/odd.csv`, 'a,b\n"1');
    write(`${folder}/files/long.csv`, `Shelf,Boxes\n${"West,4\n".repeat(40_000)}`);
    writeFileSync(join(home, folder, "files", "picture.png"), Buffer.from([0x89, 0, 0xff]));
    await open();
    await goTo("Move the stock");
    await pane().getByRole("link", { name: "Files" }).click();
    await pane().getByRole("link", { name: "At most 5 boxes" }).click();
    await pane().getByRole("link", { name: "why" }).click();
    await pane().getByText("They are old.").waitFor();
    expect(await pane().getByRole("link", { name: "Read on" }).getAttribute("target")).toBe("_blank");

    const look = async (name: string) => {
      await pane().getByRole("link", { name: "Back" }).click();
      await pane().getByRole("link", { name }).click();
    };
    await look("odd.csv");
    await pane().getByText('a,b "1').waitFor();
    await look("picture.png");
    await pane().getByText("can't be shown here").waitFor();
    await look("long.csv");
    await pane().getByText("only the beginning").waitFor();
    await pane().getByRole("gridcell", { name: "West" }).first().waitFor();
    await look("note.txt");
    await pane().getByText("Only text").waitFor();
    // The page shows what is in the file now.
    write(`${folder}/files/note.txt`, "Changed since then");
    await pane().getByText("Changed since then").waitFor();
    await pane().getByRole("button", { name: "Delete" }).click();
    await pane().getByRole("button", { name: "Cancel" }).click();
    await pane().getByRole("button", { name: "Delete" }).click();
    await pane().getByRole("button", { name: "Delete" }).click();
    await pane().getByRole("link", { name: "picture.png" }).waitFor();
    expect(existsSync(join(home, folder, "files", "note.txt"))).toBe(false);

    await pane().getByRole("button", { name: "Add", exact: true }).click();
    const path = pane().getByRole("textbox", { name: "The whole path" });
    for (const each of ["~/west", "~/east"]) {
      await path.fill(each);
      await path.press("Enter");
      await pane().getByText(`In place · ${each}`).waitFor();
    }
    await pane().getByRole("button", { name: 'Menu of "west"' }).click();
    await pane().getByRole("button", { name: "Stop using it" }).click();
    await pane().getByText("In place · ~/west").waitFor({ state: "detached" });
    expect((await readProject()).folders).toEqual(["~/east"]);
  },
);

test("a project is changed and deleted on its page", { tags: ["PROJ-1", "PROJ-8"] }, async () => {
  for (const [id, name] of [["stock", "Stock"], ["sales", "Sales"]] as const) addExpert(id, name);
  const id = await addProject({ folders: ["~/west"] });
  await open();
  await goTo("Move the stock");
  await page.getByRole("banner").or(page.locator(".stage > header")).getByRole("link", { name: "Settings" }).click();
  // Each of them is saved while the one before may be on its way.
  await page.getByRole("textbox", { name: "Goal" }).fill("Empty by March");
  await page.getByRole("checkbox", { name: /Stock/ }).check();
  await page.getByRole("checkbox", { name: /Sales/ }).check();
  await page.getByRole("checkbox", { name: /Stock/ }).uncheck();
  await page.getByRole("textbox", { name: "Rules" }).fill("Count twice");
  await page.getByRole("textbox", { name: "Name" }).fill("Move");
  await page.getByRole("textbox", { name: "Name" }).press("Enter");
  await heading("Move").waitFor();
  await expect.poll(readProject).toMatchObject({
    name: "Move",
    goal: "Empty by March",
    instructions: "Count twice",
    experts: ["sales"],
    folders: ["~/west"],
  });
  await page.getByRole("textbox", { name: "Name" }).fill("");
  await page.getByRole("textbox", { name: "Goal" }).click();
  await page.getByRole("alert").waitFor();
  expect((await readProject()).name).toBe("Move");

  await settingsPart("Pause and delete").click();
  await page.getByText(join("projects", id)).waitFor();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete everything" }).click();
  await person("Move").waitFor({ state: "detached" });
  await page.getByText("Nothing needs your decision now.").waitFor();
  expect(existsSync(join(home, "projects", id))).toBe(false);
  await page.goBack();
  await page.getByText("This project doesn't exist.").waitFor();
});

test("repositories and folders are added and removed one by one", { tags: ["PROJ-21", "SCREEN-11"] }, async () => {
  const id = await addProject({ folders: ["~/west"] });
  await open();
  await goTo("Move the stock");
  await page.locator(".stage > header").getByRole("link", { name: "Settings" }).click();
  await settingsPart("Code and folders").click();
  const field = page.getByRole("textbox", { name: "Address of a repository" });
  for (const address of ["https://a.invalid/one.git", " /two.git "]) {
    await field.fill(address);
    await field.press("Enter");
    await page.getByRole("button", { name: `Remove ${address.trim()}` }).waitFor();
    expect(await field.inputValue()).toBe("");
  }
  await page.getByRole("button", { name: "Remove https://a.invalid/one.git" }).click();
  await page.getByText("https://a.invalid/one.git", { exact: true }).waitFor({ state: "detached" });
  await page.getByRole("textbox", { name: "The whole path" }).fill("~/east");
  await page.getByRole("textbox", { name: "The whole path" }).press("Enter");
  await page.getByRole("button", { name: "Stop reading ~/east" }).waitFor();
  // The page shows a change while it is still being saved.
  const saved = { repositories: ["/two.git"], folders: ["~/west", "~/east"] };
  await expect.poll(readProject).toMatchObject(saved);

  await field.fill("no address");
  await field.press("Enter");
  await page.getByRole("alert").waitFor();
  await expect.poll(() => field.inputValue()).toBe("no address");

  // The address of the page leads back to the same part.
  await page.reload();
  await page.getByText("/two.git", { exact: true }).waitFor();
  write(`projects/${id}/PROJECT.md`, "---\ngoals: Empty\n---\n");
  await page.getByRole("alert").getByText("goals").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await settingsPart("Pause and delete").click();
  await page.getByRole("button", { name: "Delete" }).waitFor();
  await expect.poll(async () => (await settingsPart("Pause and delete").boundingBox())!.x).toBeLessThan(260);
});

test("a mistake in PROJECT.md is shown with the reason", { tags: ["PROJ-9"] }, async () => {
  const id = await addProject();
  mkdirSync(join(home, "projects", "other"));
  await open();
  await goTo("Move the stock");
  await send("Hello");
  await reply().getByText("Certainly").waitFor();
  await settle();
  write(`projects/${id}/PROJECT.md`, "---\ngoals: Empty\n---\n");
  await expect.poll(() => person(id).textContent()).toContain("goals");
  // The conversation goes on.
  await page.getByRole("alert").getByText("This project can't be used.").waitFor();
  await send("Still there?");
  await expect.poll(() => azure.requests.length).toBe(2);
  await person("other").click();
  await expect.poll(() => person("other").textContent()).toContain("PROJECT.md is missing");
});

test("the page of a project fits a narrow screen", { tags: ["PROJ-2", "SCREEN-10"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["Certainly"], calls: [ask("Count"), learn()] });
  await addProject({ goal: "Empty by March" });
  await page.setViewportSize({ width: 360, height: 640 });
  await open();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await goTo("Move the stock");
  await send("How many are there?");
  await card().waitFor();
  const tooWide = () =>
    page.evaluate(() => {
      const all = [...document.querySelectorAll(".half, main, .messages, html")];
      return Math.max(...all.map((e) => e.scrollWidth - e.clientWidth));
    });
  expect(await tooWide()).toBeLessThanOrEqual(0);
  expect(await pane().isVisible()).toBe(false);
  const button = page.getByRole("button", { name: "Side pane" });
  await expect.poll(() => button.textContent()).toBe("1");
  await button.click();
  await pane().getByRole("link", { name: "Count" }).click();
  await pane().getByRole("button", { name: "Allow once" }).click();
  await pane().getByText("Certainly").waitFor();
  expect(await tooWide()).toBeLessThanOrEqual(0);
  await button.click();
  await expect.poll(() => pane().isVisible()).toBe(false);
  await page.getByRole("main").getByText("How many are there?").waitFor();
  await page.getByRole("link", { name: "Settings", exact: true }).last().click();
  await page.getByRole("textbox", { name: "Goal" }).waitFor();
  expect(await tooWide()).toBeLessThanOrEqual(0);
});

test("no button or field in the settings of a project covers what is below", { tags: ["SCREEN-10"] }, async () => {
  addExpert("stock", "Stock");
  await addProject();
  await open();
  await goTo("Move the stock");
  await page.locator(".stage > header").getByRole("link", { name: "Settings" }).click();
  await page.getByRole("textbox", { name: "Goal" }).waitFor();
  const parts = page.getByRole("navigation", { name: "Parts of the settings" }).getByRole("link");
  const names = await parts.allTextContents();
  /** The names of those that reach over the end of their row or their section */
  const covering = () =>
    page.locator("main :is(section, .row)").evaluateAll((all) =>
      all.flatMap((around) => {
        const end = around.getBoundingClientRect().bottom + 1;
        const inside = [...around.querySelectorAll("button, select, input, textarea")];
        return inside.filter((e) => e.getBoundingClientRect().bottom > end).map((e) => e.ariaLabel ?? e.textContent);
      }),
    );
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    for (const name of names) {
      await settingsPart(name).click();
      await expect.poll(() => settingsPart(name).getAttribute("aria-current")).toBe("page");
      await expect.poll(covering, { message: `${name}, ${width} wide` }).toEqual([]);
    }
  }
});

test("what is typed into the settings is saved however the user leaves them", { tags: ["SCREEN-23"] }, async () => {
  await addProject();
  await open();
  const saved: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" && request.url().includes("/api/projects/")) saved.push(request.postData()!);
  });
  const goal = page.getByRole("textbox", { name: "Goal" });
  const write = async (text: string) => {
    await goTo("Move the stock");
    await page.locator(".stage > header").getByRole("link", { name: "Settings" }).click();
    await goal.fill(text);
  };
  const readGoal = async () => (await readProject()).goal;

  await write("Before March");
  await goal.press("ControlOrMeta+1");
  await expect.poll(readGoal).toBe("Before March");
  await write("Before April");
  await page.goBack();
  await expect.poll(readGoal).toBe("Before April");
  await write("Before May");
  await person("tsukibito").click();
  await expect.poll(readGoal).toBe("Before May");
  // The field and the end of its page don't both save it.
  await page.getByText("Nothing needs your decision now.").waitFor();
  expect(saved.map((text) => JSON.parse(text).goal)).toEqual(["Before March", "Before April", "Before May"]);

  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const port = page.getByRole("region", { name: "Port", exact: true }).getByRole("spinbutton");
  await port.fill("5000");
  await port.press("ControlOrMeta+1");
  await expect.poll(async () => (await get<SettingsView>("/api/settings")).values.port).toBe(5000);
});

test("a change from elsewhere doesn't replace what the user is typing", { tags: ["SCREEN-23"] }, async () => {
  const id = await addProject({ goal: "Before March" });
  await open();
  await goTo("Move the stock");
  await page.locator(".stage > header").getByRole("link", { name: "Settings" }).click();
  const goal = page.getByRole("textbox", { name: "Goal" });
  const change = async (goal: string, name: string) => {
    await patch(`/api/projects/${id}`, { goal, name });
    // From then on, the page has both.
    await page.getByRole("heading", { name, exact: true }).waitFor();
  };

  await change("Before April", "Move it");
  await expect.poll(() => goal.inputValue()).toBe("Before April");
  await goal.fill("Before May");
  await change("Before June", "Move all of it");
  expect(await goal.inputValue()).toBe("Before May");
  await goal.press("ControlOrMeta+1");
  await expect.poll(async () => (await readProject()).goal).toBe("Before May");
});

test("the projects and the experts are folded, each with its heading", { tags: ["SCREEN-19"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["Certainly"], calls: [ask("Count"), learn()] });
  await addProject();
  await open();
  await goTo("Move the stock");
  await send("How many are there?");
  await pane().getByRole("heading", { name: "Needs you 1" }).waitFor();
  const list = page.getByRole("navigation", { name: "tsukibito and the experts" });
  const part = (name: string) => list.getByRole("button", { name });
  const entries = () => list.getByRole("list").getByRole("link").evaluateAll((all) => all.map((e) => e.ariaLabel));
  expect(await part("Projects").textContent()).toBe("Projects");

  await part("Projects").click();
  await expect.poll(entries).toEqual(["Stock", null]);
  expect(await part("Projects").getAttribute("aria-expanded")).toBe("false");
  expect(await part("Projects").textContent()).toBe("ProjectsNeeds you");
  expect(await part("Experts").textContent()).toBe("Experts");
  // The number that the project had goes to the expert.
  await message().press("ControlOrMeta+2");
  await heading("Stock").waitFor();

  await page.reload();
  await expect.poll(entries).toEqual(["Stock", null]);
  await part("Experts").click();
  await expect.poll(entries).toEqual([]);
  expect(await part("Experts").textContent()).toBe("ExpertsNeeds you");

  // On a narrow screen the list closes for an entry, but not for a heading.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await part("Projects").click();
  await expect.poll(entries).toEqual(["Move the stock", null]);
  await person("Move the stock").click();
  await list.waitFor({ state: "hidden" });
});

test("a key closes the pane on the right and opens it again", { tags: ["SCREEN-18"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["Certainly"], calls: [ask("Count"), learn()] });
  await addProject({ goal: "Empty by March" });
  await open();
  const button = page.getByRole("button", { name: "Side pane" });
  await message().waitFor();
  expect(await button.count()).toBe(0);
  await goTo("Move the stock");
  await send("How many are there?");
  await card().waitFor();
  await pane().getByRole("link", { name: "Count" }).click();
  // The pane has the question now.
  await pane().getByRole("region", { name: "Question" }).waitFor();
  await expect.poll(() => card().count()).toBe(1);

  // It works while typing, and types nothing.
  await message().first().press("ControlOrMeta+.");
  await pane().waitFor({ state: "hidden" });
  expect(await button.getAttribute("aria-expanded")).toBe("false");
  await expect.poll(() => button.textContent()).toBe("1");
  expect(await message().inputValue()).toBe("");
  // The question goes to the conversation, or nobody would see it.
  await page.getByRole("main").getByRole("region", { name: "Question" }).waitFor();
  await page.reload();
  await card().waitFor();
  expect(await pane().count()).toBe(0);

  // It comes back with the same request, also by a link to it.
  await button.click();
  await pane().getByRole("heading", { name: "Count" }).waitFor();
  await page.keyboard.press("ControlOrMeta+.");
  await pane().waitFor({ state: "hidden" });
  await page.getByRole("main").getByRole("link", { name: "Count", exact: true }).click();
  await pane().getByRole("heading", { name: "Count" }).waitFor();

  // Another conversation leaves it closed until something is opened in it.
  await page.keyboard.press("ControlOrMeta+.");
  await page.goto(`${new URL(page.url()).origin}/#project/move-the-stock/new`);
  await expect.poll(() => page.getByRole("main").getByText("How many are there?").count()).toBe(0);
  expect(await pane().count()).toBe(0);
  await page.goto(`${new URL(page.url()).origin}/#project/move-the-stock/files`);
  await pane().getByRole("link", { name: "Files" }).waitFor();
});

test("a project is paused, archived, and brought back", { tags: ["PROJ-13", "PROJ-14"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["Certainly"], calls: [ask("Count"), learn(), learn()] });
  await addProject({ goal: "Empty by March" });
  await open();
  await goTo("Move the stock");
  await send("How many are there?");
  await pane().getByRole("heading", { name: "Needs you 1" }).waitFor();
  const settings = async () => {
    await page.locator(".stage > header").getByRole("link", { name: "Settings" }).click();
    await settingsPart("Pause and delete").click();
  };
  await settings();
  await page.getByRole("button", { name: "Pause" }).click();
  await expect.poll(() => person("Move the stock").textContent()).toContain("Paused");
  await page.getByRole("link", { name: "Back to the conversation" }).click();
  await page.getByText("This project is paused.").waitFor();
  expect(await message().count()).toBe(0);
  await pane().getByRole("heading", { name: "In line 1" }).waitFor();
  await pane().getByText("Goes on when the project does").waitFor();
  await page.getByRole("button", { name: "Resume" }).click();
  await message().waitFor();
  await pane().getByRole("heading", { name: "Needs you 1" }).waitFor();

  await settings();
  await page.getByRole("button", { name: "Archive" }).click();
  await heading("Archive").waitFor();
  await person("Move the stock").waitFor({ state: "detached" });
  await person("tsukibito").click();
  await page.getByText("Nothing needs your decision now.").waitFor();
  await person("Archive (1)").click();
  await page.getByRole("main").getByRole("link", { name: "Move the stock" }).click();
  await page.getByText("This project is archived.").waitFor();
  await page.goBack();
  await page.getByRole("button", { name: "Restore Move the stock" }).click();
  await message().waitFor();
  await pane().getByRole("heading", { name: "Needs you 1" }).waitFor();
  await person("Move the stock").waitFor();
  expect(await person("Archive").count()).toBe(0);
});

test("a project has a model, and shows what it has used", { tags: ["PROJ-15", "PROJ-16"] }, async () => {
  await addProject();
  await open();
  await goTo("Move the stock");
  const picker = page.getByRole("combobox", { name: "Model" });
  await expect.poll(() => picker.inputValue()).toBe(FIRST);
  await page.locator(".stage > header").getByRole("link", { name: "Settings" }).click();
  await heading("Model and effort").waitFor();
  const choose = (name: string, option: string) =>
    page.getByRole("combobox", { name, exact: true }).selectOption(option);
  await choose("Model of tsukibito", SECOND);
  await choose("Model of requests", FIRST);
  await choose("Effort of requests", "low");
  await expect
    .poll(readProject)
    .toMatchObject({ managerModel: SECOND, managerEffort: null, model: FIRST, effort: "low" });
  await choose("Effort of requests", "");
  await expect.poll(readProject).toMatchObject({ model: FIRST, effort: null });
  await page.getByRole("link", { name: "Back to the conversation" }).click();
  await message().waitFor();
  await expect.poll(() => picker.inputValue()).toBe(SECOND);

  const used = page.locator(".load").getByRole("link", { name: "this month" });
  expect(await used.count()).toBe(0);
  await send("Hello");
  await used.click();
  await page.getByRole("button", { name: "Project", exact: true }).click();
  await page.getByRole("gridcell", { name: "Move the stock" }).waitFor();
});

test("the user hears of a project what they want to hear", { tags: ["AUTO-9", "PROJ-30"] }, async () => {
  for (const id of ["pears", "plums", "apples"]) addExpert(id, id);
  /** What tsukibito does when the user says to count them */
  const count = (id: string) => ({
    ...{ by: `Count the ${id}`, name: "ask_expert" },
    args: { expert: id, title: `Many ${id}`, message: "Count", follow_up: true },
  });
  const finish = (id: string) => ({
    ...{ by: `Instructions for ${id}`, name: "finish_request" },
    args: { conclusion: "Counted" },
  });
  const look = { by: "Instructions for plums", name: "web_fetch", args: { url: "https://a.invalid/" } };
  const when = { kind: "schedule", time: "12:00", days: [] };
  const plan = {
    ...{ by: "Every day", name: "save_trigger" },
    args: { expert: "apples", title: "Daily count", message: "Count", when },
  };
  const calls = [count("pears"), finish("pears"), count("plums"), look, count("apples"), finish("apples"), plan];
  await restartWith({ words: ["ok"], calls });
  const quiet = await addProject({ name: "Quiet", notifyManager: false, notifyRequests: "needed" });
  const loud = await addProject({ name: "Loud" });
  const { told, clickLast } = await watchNotifications();
  await open();
  await goTo("Loud");
  await page.locator(".stage > header").getByRole("link", { name: "Settings" }).click();
  await settingsPart("Notifications").click();
  await page.getByRole("button", { name: "Turn on notifications" }).click();
  await page.getByRole("button", { name: "Turn on notifications" }).waitFor({ state: "detached" });
  await person("tsukibito").click();

  const say = async (project: string, text: string) => {
    const { id } = await (await post("/api/chats", { model: FIRST, project })).json();
    await post(`/api/chats/${id}/messages`, { text, model: FIRST });
    return id as string;
  };
  const wentOn = async (id: string) =>
    (await get<ChatSummary[]>("/api/chats")).find((chat) => chat.id === id)?.wentOn;
  // It ends and tsukibito goes on, but only the question of the next one comes.
  const pears = await say(quiet, "Count the pears");
  await expect.poll(() => wentOn(pears)).toBeTruthy();
  await say(quiet, "Count the plums");
  await expect.poll(told).toEqual(["Many plums: Needs you"]);

  const apples = await say(loud, "Count the apples");
  await expect.poll(async () => (await told()).slice(1).sort()).toEqual([
    "Count the apples: tsukibito has gone on with the answers",
    "Many apples: Done · Counted",
  ]);
  await post(`/api/chats/${apples}/messages`, { text: "Every day", model: FIRST });
  await expect.poll(async () => (await told()).slice(3)).toEqual([
    "Count the apples: Needs you · May I let apples start this by itself?",
  ]);
  await clickLast();
  await card().waitFor();

  // The settings say what comes, before the user has to find out.
  await goTo("Quiet");
  await page.locator(".stage > header").getByRole("link", { name: "Settings" }).click();
  await settingsPart("Notifications").click();
  const preview = (count: number) => page.getByText(`${count} of the latest 3 would notify you.`).waitFor();
  const toggle = (name: string) => page.getByRole("switch", { name });
  await preview(1);
  await toggle("tsukibito").click();
  await preview(2);
  const which = page.getByRole("combobox", { name: "Requests and automatic work" });
  await which.selectOption("All that end or ask");
  await preview(3);
  await which.selectOption("None");
  await preview(1);
  await toggle("Notifications of this project").click();
  await preview(0);
  expect(await which.isDisabled()).toBe(true);
  expect(await toggle("tsukibito").isDisabled()).toBe(true);
  await toggle("Notifications of this project").click();
  await which.selectOption("All that end or ask");
  await preview(3);
  // What is as usual doesn't stand in the file.
  const file = () => readFileSync(join(home, "projects", quiet, "PROJECT.md"), "utf8");
  await expect.poll(file).not.toContain("notify");
});

test("the user starts tsukibito anew in the settings of a project", { tags: ["PROJ-31"] }, async () => {
  const goesOn = Promise.withResolvers<void>();
  await restartWith({ words: ["Cer", "tain", "ly"], until: goesOn.promise });
  await addProject();
  await open();
  await goTo("Move the stock");
  await send("How many are there?");
  await page.getByText("Cer").waitFor();
  await page.locator(".stage > header").getByRole("link", { name: "Settings" }).click();
  await settingsPart("Pause and delete").click();
  await page.getByRole("button", { name: "Restart" }).click();
  await page.getByText("tsukibito has started again.").waitFor();
  goesOn.resolve();
  await page.getByRole("link", { name: "Back to the conversation" }).click();
  await page.getByText("The work goes on from there.").waitFor();
  await page.getByText("Certainly").waitFor();
});

test("the user corrects the memory in the settings of a project", { tags: ["PROJ-32", "PROJ-33", "SCREEN-25"] }, async () => {
  const project = await addProject({ goal: "Empty by March" });
  const memory = join(home, "projects", project, "memory");
  const saved = () => readFileSync(join(memory, "limit.md"), "utf8");
  write(`projects/${project}/memory/limit.md`, "# At most 5 boxes\n\nBecause of the fire doors");
  write(`projects/${project}/memory/order.md`, "# Merge the shelves first");
  await open();
  await goTo("Move the stock");
  await page.locator(".stage > header").getByRole("link", { name: "Settings" }).click();
  await settingsPart("Memory").click();
  await page.getByLabel("Sent each time").getByText(/^about \d\d0$/).waitFor();

  const notes = page.locator(".notes > li");
  expect(await notes.count()).toBe(2);
  const limit = notes.filter({ hasText: "At most" });
  await limit.locator("summary").click();
  await limit.getByText("Because of the fire doors").waitFor();
  await limit.getByRole("button", { name: "Rewrite" }).click();
  const text = limit.getByRole("textbox", { name: "At most 5 boxes" });
  await text.fill("# At most 9 boxes\n\nThere are new doors");
  await limit.getByRole("button", { name: "Save" }).click();
  await limit.getByText("At most 9 boxes").waitFor();
  await limit.getByText("There are new doors").waitFor();
  await expect.poll(saved).toBe("# At most 9 boxes\n\nThere are new doors");
  await limit.getByRole("textbox").waitFor({ state: "detached" });

  // Someone else changes it while the user writes. What the user has written stays there.
  await limit.getByRole("button", { name: "Rewrite" }).click();
  await limit.getByRole("textbox").fill("# At most 3 boxes");
  writeFileSync(join(memory, "limit.md"), "# At most 7 boxes");
  await limit.getByRole("button", { name: "Save" }).click();
  await page.getByRole("alert").getByText("has changed").waitFor();
  expect(saved()).toBe("# At most 7 boxes");
  expect(await limit.getByRole("textbox").inputValue()).toBe("# At most 3 boxes");

  const order = notes.filter({ hasText: "Merge the shelves first" });
  await order.locator("summary").click();
  await order.getByRole("button", { name: "Delete" }).click();
  expect(existsSync(join(memory, "order.md"))).toBe(true);
  await order.getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => notes.count()).toBe(1);
  await expect.poll(() => existsSync(join(memory, "order.md"))).toBe(false);
  // The model has had nothing to do with any of this.
  expect(azure.requests).toEqual([]);

  await page.getByRole("textbox", { name: "What tsukibito should correct" }).fill("Forget the doors");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("status").getByText("Certainly").waitFor();
  expect(JSON.stringify(azure.requests[0]!.body)).toContain("Correct the memory of this project: Forget the doors");
  await page.getByRole("link", { name: "Open the conversation" }).click();
  await reply().getByText("Certainly").waitFor();

  // What the user has corrected can be brought back.
  await page.locator(".stage > header").getByRole("link", { name: "Settings" }).click();
  await settingsPart("Memory").click();
  // What the user was rewriting is still there.
  await limit.getByText("This has changed since you began, so it can't be saved.").waitFor();
  await limit.getByRole("button", { name: "Cancel" }).click();
  await limit.getByRole("link", { name: "Earlier versions" }).click();
  await page.getByRole("combobox", { name: "Versions" }).selectOption("1");
  await page.getByText("Because of the fire doors").waitFor();
  await page.getByRole("button", { name: "Bring this version back" }).click();
  await expect.poll(saved).toBe("# At most 5 boxes\n\nBecause of the fire doors");
});

test("the conversation says when it goes on after a usage limit", { tags: ["CHAT-12", "PROJ-25"] }, async () => {
  addExpert("stock", "Stock");
  let isOver = false;
  // Only the expert reaches it.
  const limited = (content: string) => !isOver && content.includes(STOCK);
  await restartWith({ words: ["Certainly"], calls: [ask("Count"), ask("Sum")], limited });
  await addProject();
  await open();
  await goTo("Move the stock");
  await send("Count the stock");
  await expect.poll(() => pane().getByText("Goes on once a usage limit is over").count()).toBe(2);
  await pane().getByRole("link", { name: "Count" }).click();
  await pane().getByText(/A usage limit is reached. The next try is at \d\d:\d\d/).waitFor();
  expect(await page.getByRole("alert").count()).toBe(0);
  isOver = true;
  await pane().getByRole("button", { name: "Try now" }).click();
  await pane().getByText("Certainly").waitFor();
  expect(await pane().getByText("A usage limit is reached").count()).toBe(0);

  await pane().getByRole("link", { name: "Back" }).click();
  await pane().getByRole("link", { name: "Sum" }).click();
  await pane().getByRole("button", { name: "Give up" }).click();
  await pane().getByRole("alert").getByText(/limit reached/i).waitFor();

  await page.locator(".stage > header").getByRole("link", { name: "Settings" }).click();
  const goesOn = page.getByRole("switch", { name: "Go on by itself after a limit or an outage" });
  expect(await goesOn.getAttribute("aria-checked")).toBe("true");
  await goesOn.click();
  await expect.poll(async () => (await readProject()).resumeAfterLimit).toBe(false);
});

test("the conversation says when it tries again after an outage, and why", { tags: ["CHAT-21", "PROJ-25"] }, async () => {
  addExpert("stock", "Stock");
  let isDown = true;
  // Only the expert meets it.
  const down = (content: string) => isDown && content.includes(STOCK);
  await restartWith({ words: ["Certainly"], calls: [ask("Count")], down });
  await addProject();
  await open();
  await goTo("Move the stock");
  await send("Count the stock");
  await pane().getByText("Goes on once the model answers again").waitFor();
  await pane().getByRole("link", { name: "Count" }).click();
  const notice = pane().getByText(/The model doesn't answer. The next try is at \d\d:\d\d/);
  await notice.waitFor();
  expect(await notice.textContent()).toContain("Out of service");
  expect(await page.getByRole("alert").count()).toBe(0);
  isDown = false;
  await pane().getByRole("button", { name: "Try now" }).click();
  await pane().getByText("Certainly").waitFor();
  expect(await notice.count()).toBe(0);
});

// Copilot dates the requests that ended in this month.
test.skipIf(ahead !== 0)("the user sees what a project has used, and what for", { tags: ["USAGE-5"] }, async () => {
  addExpert("stock", "Stock");
  const calls = [
    { ...ask("Count"), by: "Count the stock" },
    keep(STOCK, { kind: "files", name: "count.csv", content: "Shelf,Boxes" }),
    keep(STOCK, { kind: "memory", name: "limits.md", content: "# Limits" }),
    { by: STOCK, name: "finish_request", args: { conclusion: "Counted" } },
  ];
  // A dollar per reply
  const prices = { "gpt-5": { input: 10_000, cached: 10_000, output: 0 } };
  await restartWith({ words: ["ok"], calls }, { prices });
  const project = await addProject();
  const once = { day: "2020-01-31", chatId: "gone", expert: null, model: "gpt-5", provider: "azure" };
  const tokens = { automatic: false, input: 1000, cached: 0, output: 1000, credits: 0 };
  write("usage/2020-01.json", JSON.stringify([{ ...once, ...tokens, project }]));
  await open();
  // This is not part of the project.
  await send("How many are there?");
  await reply().getByText("ok").waitFor();
  await goTo("Move the stock");
  await send("Count the stock");
  await pane().getByRole("heading", { name: "To look at 1" }).waitFor();
  await settle();
  await page.locator(".stage > header").getByRole("link", { name: "Settings" }).click();
  await page.getByText("Its conversations took $2.00 of $6.00 in this month.").waitFor();

  await settingsPart("Usage").click();
  await expect.poll(cells).toEqual([
    ...["Count", "Stock", "$4.000", "420", "80%"],
    ...["Count the stock", "tsukibito", "$2.000", "210", "80%"],
  ]);
  expect(await page.locator(".total").textContent()).toBe("$6.00");
  const kinds = page.getByRole("list").filter({ hasText: "From the cache" });
  expect(await kinds.getByRole("listitem").allTextContents()).toEqual([
    "From the cache 480 (76%)",
    "Not from the cache 120 (19%)",
    "Written by the model 30 (5%)",
  ]);
  const made = () => page.getByRole("definition").allTextContents();
  await expect.poll(made).toEqual(["1", "0", "1"]);

  await page.getByRole("combobox", { name: "Month" }).selectOption("January 2020");
  await expect.poll(cells).toEqual(["Deleted conversation", "tsukibito", "$10.000", "2,000", "0%"]);
  expect(await made()).toEqual(["0", "0", "0"]);
});

test("a conversation becomes a project, and moves to another one", { tags: ["PROJ-17"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  await addProject({ name: "Sell the pears" });
  await open();
  await talkTo("Stock");
  await send("Move the stock");
  await reply().getByText("Certainly").waitFor();
  const move = page.getByRole("combobox", { name: "Move to a project" });
  await move.selectOption("Create a project");
  await page.getByText('The conversation "Move the stock" moves into it').waitFor();
  expect(await page.getByRole("textbox", { name: "Name" }).inputValue()).toBe("Move the stock");
  await page.getByRole("checkbox", { name: /Sales/ }).check();
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await heading("Move the stock").first().waitFor();
  await pane().getByText("Certainly").waitFor();
  const all = await get<Project[]>("/api/projects");
  expect(all.map(({ name, experts }) => [name, experts])).toEqual([
    ["Move the stock", ["sales", "stock"]],
    ["Sell the pears", []],
  ]);

  await pane().getByRole("combobox", { name: "Move to a project" }).selectOption("Sell the pears");
  await heading("Sell the pears").waitFor();
  await pane().getByText("Certainly").waitFor();
  await pane().getByRole("combobox", { name: "Move to a project" }).selectOption("Without a project");
  await pane().waitFor({ state: "detached" });
  await reply().getByText("Certainly").waitFor();
});

test("automatic work is set up beside the conversation", { tags: ["PROJ-12"] }, async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  await restartWith({ words: ["Certainly"], calls: [] });
  await addProject({ experts: ["stock"] });
  await open();
  await goTo("Move the stock");
  await pane().getByRole("link", { name: "Automatic work" }).click();
  await pane().getByText("Nothing is set up yet.").waitFor();
  await pane().getByRole("button", { name: "Add automatic work" }).click();
  await pane().getByRole("textbox", { name: "Title" }).fill("Morning count");
  await pane().getByRole("textbox", { name: "What to do" }).fill("Count the apples");
  // Only Stock works on the project, so there is nobody to choose.
  expect(await pane().getByRole("combobox", { name: "Expert" }).count()).toBe(0);
  await pane().getByRole("button", { name: "Save" }).click();
  await pane().getByRole("button", { name: "Run now" }).click();
  await pane().getByRole("link", { name: /Needs you/ }).waitFor();
  await pane().getByRole("link", { name: "Threads" }).click();
  await pane().getByRole("link", { name: "Morning count" }).waitFor();

  // The page for all automatic work says where it belongs, and a change keeps it there.
  await person("tsukibito").click();
  await tab("Automatic work").click();
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("Evening count");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("listitem").filter({ hasText: "Evening count" }).getByRole("link", { name: "Move the stock" }).click();
  await pane().getByText("Evening count").waitFor();
});
