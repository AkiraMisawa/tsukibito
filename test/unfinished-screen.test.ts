import { writeFileSync } from "node:fs";
import type { Locator } from "playwright-core";
import { expect, test } from "vitest";
import type { Trigger, Triggers } from "../shared/triggers.ts";
import { addDays, localDay, mondayOf } from "../shared/days.ts";
import { message, open, page, person, posts, readyToSend, reply, send, talkTo } from "./browser.ts";
import { ANSWERS, startFakeForge } from "./fake-forge.ts";
import { addExpert, write } from "./folders.ts";
import { get, post, put, restartWith, settle } from "./harness.ts";
import { check, FAILED, PASSED, publish } from "./published.ts";

// What the user has typed but not sent or saved, wherever they typed it.

const main = () => page.getByRole("main");
const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
const field = (name: string) => page.getByRole("textbox", { name, exact: true });
const intake = () => page.getByRole("textbox", { name: /^Paste a message/ });
const outdated = () => page.getByText("This has changed since you began");
/** A field gets its text a moment after the page is there. */
const expectText = (field: Locator, text: string) => expect.poll(() => field.inputValue()).toBe(text);
const goTo = (address: string) => page.evaluate((address) => void (location.hash = address), address);

/** Goes to another page with a key. So the field doesn't lose the focus before it is gone. */
async function leave(): Promise<void> {
  await page.keyboard.press("ControlOrMeta+1");
  await page.locator("main:has(p.when) .name", { hasText: "tsukibito" }).waitFor();
}

/** Goes to another page and comes back. */
async function lookAway(): Promise<void> {
  await leave();
  await page.goBack();
}

async function addProject(): Promise<string> {
  return (await (await post("/api/projects", { name: "Move the stock" })).json()).id;
}

const TRIGGER = {
  expert: "stock",
  title: "Morning count",
  message: "Count the pears",
  when: { kind: "schedule", time: "09:00", days: [] },
  maxTokens: 200_000,
  maxRunsPerDay: 3,
  enabled: false,
};

test("what is new stays over a restart until it is saved or given up", { tags: ["SCREEN-14", "SCREEN-24"] }, async () => {
  addExpert("stock", "Stock");
  const project = await addProject();
  await open();
  const forms: { address: string; begin?: string; input: Locator; giveUp?: string }[] = [
    { address: "#triggers", begin: "Add automatic work", input: field("Title"), giveUp: "Cancel" },
    { address: `#project/${project}/triggers`, begin: "Add automatic work", input: field("Title"), giveUp: "Cancel" },
    { address: "#standards", begin: "New standard", input: field("Name"), giveUp: "Cancel" },
    { address: "#new-project", input: field("Goal"), giveUp: "Cancel" },
    { address: `#project/${project}/settings/memory`, input: field("What tsukibito should correct") },
    { address: "#tasks", input: intake(), giveUp: "Discard" },
  ];
  const textOf = (address: string) => `For ${address}`;

  for (const { address, begin, input } of forms) {
    await goTo(address);
    if (begin) await button(begin).click();
    await input.fill(textOf(address));
    await lookAway();
    await expectText(input, textOf(address));
  }
  await leave();
  await page.reload();
  for (const { address, begin, input, giveUp } of forms) {
    await goTo(address);
    await expectText(input, textOf(address));
    if (giveUp) await button(giveUp).click();
    else await input.fill("");
    if (begin) await button(begin).waitFor();
  }
  await page.reload();
  for (const { address, begin, input } of forms) {
    await goTo(address);
    if (begin) await button(begin).click();
    await expectText(input, "");
  }
});

test("a project that isn't created yet stays as it was typed", { tags: ["SCREEN-14", "SCREEN-24", "PROJ-1"] }, async () => {
  addExpert("stock", "Stock");
  await open();
  const stock = () => page.getByRole("checkbox", { name: /Stock/ });
  await person("Create a project").click();
  await field("Name").fill("Move the stock");
  await stock().check();
  await field("Goal").fill("Empty by March");
  // Nothing is trimmed while the user types.
  await field("Repositories").fill("https://example.com/one.git\n");
  await page.reload();
  await expectText(field("Repositories"), "https://example.com/one.git\n");
  await expectText(field("Name"), "Move the stock");
  await expectText(field("Goal"), "Empty by March");
  await expect.poll(() => stock().isChecked()).toBe(true);

  // The focus is still in the field when the page goes away.
  await field("Name").press("Enter");
  await page.getByRole("heading", { name: "Move the stock", exact: true }).waitFor();
  const repositories = ["https://example.com/one.git"];
  await expect.poll(() => get("/api/projects")).toMatchObject([{ experts: ["stock"], repositories }]);
  await person("Create a project").click();
  await expectText(field("Name"), "");
});

test("a project from a conversation is kept apart from any other", { tags: ["SCREEN-14", "PROJ-17"] }, async () => {
  addExpert("stock", "Stock");
  await open();
  await person("Create a project").click();
  await field("Goal").fill("Empty by March");
  await talkTo("Stock");
  await send("Move the stock");
  await reply().getByText("Certainly").waitFor();
  const begin = () => page.getByRole("combobox", { name: "Move to a project" }).selectOption("Create a project");
  const ownForm = async () => {
    await person("Create a project").click();
    await expectText(field("Goal"), "Empty by March");
    await expectText(field("Name"), "");
  };

  await begin();
  await expectText(field("Name"), "Move the stock");
  await field("Name").fill("Moved");
  await ownForm();
  await page.goBack();
  await expectText(field("Name"), "Moved");
  await button("Cancel").click();
  await begin();
  await expectText(field("Name"), "Move the stock");
  await button("Create").click();
  await page.getByRole("heading", { name: "Move the stock", exact: true }).first().waitFor();
  await ownForm();
});

test("the address of a calendar isn't kept", { tags: ["SCREEN-14", "TASK-15"] }, async () => {
  await open();
  const showCalendar = () => page.getByRole("link", { name: "Calendar", exact: true }).click();
  await goTo("#tasks");
  await showCalendar();
  const address = main().getByRole("region", { name: "Calendars" }).getByRole("textbox", { name: "Address" });
  await address.fill("https://example.com/hidden.ics");
  await leave();
  await goTo("#tasks");
  await showCalendar();
  await expectText(address, "");
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("hidden.ics");
});

test("a message and what it replies to stay over a restart", { tags: ["SCREEN-14", "SCREEN-24", "CHAT-9"] }, async () => {
  addExpert("stock", "Stock");
  const calls = [
    { by: "ask_expert", name: "ask_expert", args: { expert: "stock", title: "Count", message: "Count" } },
    { by: "Instructions for stock", name: "finish_request", args: { conclusion: "16" } },
  ];
  await restartWith({ words: ["It is 16"], calls });
  await open();
  await send("Count the stock");
  await posts().waitFor();
  await settle();
  await posts().first().hover();
  await button("Reply to Stock").first().click();
  await message().fill("And the pears?");
  await page.locator("input[type=file]").setInputFiles({ name: "pears.txt", mimeType: "text/plain", buffer: Buffer.from("12") });
  await page.getByText("pears.txt").waitFor();
  await page.reload();
  await expectText(message(), "And the pears?");
  await page.getByPlaceholder("Reply to Stock").waitFor();
  // The browser can't keep a file.
  expect(await page.getByText("pears.txt").count()).toBe(0);
  await readyToSend();
  await message().press("Enter");
  await expect.poll(() => posts().count()).toBe(2);
  // The text stays until the app has said that it is sent, which can be after the reply.
  await expectText(message(), "");
  await page.reload();
  await posts().nth(1).waitFor();
  expect(await message().inputValue()).toBe("");

  // Nothing stays of a conversation that is deleted.
  await message().fill("Forget the pears");
  const stored = () => page.evaluate(() => JSON.stringify(localStorage));
  await expect.poll(stored).toContain("Forget the pears");
  await button("Delete").click();
  await button("Delete").click();
  await expect.poll(stored).not.toContain("Forget the pears");
});

test("nothing stays of a project that is deleted", { tags: ["SCREEN-24"] }, async () => {
  const project = await addProject();
  await open();
  await goTo(`#project/${project}`);
  await message().fill("Count the pears");
  const stored = () => page.evaluate(() => JSON.stringify(localStorage));
  await expect.poll(stored).toContain("Count the pears");
  await goTo(`#project/${project}/settings/state`);
  await button("Delete").click();
  await button("Delete everything").click();
  await expect.poll(stored).not.toContain("Count the pears");
});

test("a message for a task means the days around the one when it was pasted", { tags: ["TASK-2", "SCREEN-24"] }, async () => {
  const monday = addDays(mondayOf(localDay(new Date())), 7);
  await page.clock.setFixedTime(new Date(`${monday}T09:00:00`));
  await open();
  await goTo("#tasks");
  await intake().fill("Kim: Count the pears by tomorrow");
  const due = main().getByRole("region", { name: "New task" }).getByLabel("Due", { exact: true });
  await expectText(due, addDays(monday, 1));
  await main().getByLabel("What to do").fill("Count all pears");
  await page.reload();
  await page.clock.setFixedTime(new Date(`${addDays(monday, 2)}T09:00:00`));
  await page.reload();
  await expectText(due, addDays(monday, 1));
  await expectText(main().getByLabel("What to do"), "Count all pears");
});

test("what the user is changing stays, and the form says if that has changed meanwhile", { tags: ["SCREEN-14", "SCREEN-25", "AUTO-5"] }, async () => {
  addExpert("stock", "Stock");
  await post("/api/triggers", TRIGGER);
  const saved = async () => (await get<Triggers>("/api/triggers")).triggers;
  const [{ id }] = (await saved()) as [Trigger];
  await open();
  await goTo("#triggers");
  await button("Edit").click();
  await field("Title").fill("Evening count");
  await lookAway();
  await expectText(field("Title"), "Evening count");
  expect(await outdated().count()).toBe(0);
  await put(`/api/triggers/${id}`, { ...TRIGGER, message: "Count the apples" });
  await outdated().waitFor();
  // What the user hasn't touched is what it is now.
  await expectText(field("What to do"), "Count the apples");
  await button("Save").click();
  await button("Edit").waitFor();
  await expect.poll(saved).toMatchObject([{ title: "Evening count", message: "Count the apples" }]);

  await goTo("#standards");
  await button('Edit "Architecture"').click();
  await field("Name").fill("Structure");
  await lookAway();
  await expectText(field("Name"), "Structure");
  await button("Cancel").click();
  await button('Edit "Architecture"').click();
  await expectText(field("Name"), "Architecture");
});

test("a text that the user rewrites stays with what they began from", { tags: ["SCREEN-14", "SCREEN-25", "PROJ-40"] }, async () => {
  const project = await addProject();
  const note = write(`projects/${project}/memory/limit.md`, "# At most 5 boxes\n\nBecause of the doors");
  write(`projects/${project}/files/plan.md`, "# The plan\n\nFirst the pears\n\nThen the apples");
  await open();

  await goTo(`#project/${project}/settings/memory`);
  await page.locator(".notes summary").click();
  await button("Rewrite").click();
  await field("At most 5 boxes").fill("# At most 9 boxes");
  await lookAway();
  await expectText(field("At most 5 boxes"), "# At most 9 boxes");
  writeFileSync(note, "# At most 7 boxes");
  await leave();
  await page.goBack();
  await outdated().waitFor();
  await expectText(page.locator(".notes textarea"), "# At most 9 boxes");
  await button("Cancel").click();
  await main().getByText("At most 7 boxes").waitFor();

  await goTo(`#project/${project}/files/files%2Fplan.md`);
  const pane = page.getByRole("complementary", { name: "Threads, tasks and files" });
  await pane.getByText("Then the apples").hover();
  await pane.locator(".passage", { hasText: "Then the apples" }).getByRole("button", { name: "Rewrite" }).click();
  await field("The plan").fill("Then the plums");
  await lookAway();
  await expectText(field("The plan"), "Then the plums");
  await pane.getByText("First the pears").waitFor();
  await button("Save").click();
  await pane.locator("p", { hasText: "Then the plums" }).waitFor();
  expect(await pane.getByRole("textbox").count()).toBe(0);
});

test("comments and the summary of a review stay until they are saved", { tags: ["SCREEN-14", "REVIEW-2"] }, async () => {
  const forge = await startFakeForge();
  const change = { "price.txt": "one\n2\nthree\nfour\n" };
  const { html_url } = await forge.propose("Use digits", "Shorter", change);
  const comments = [{ file: "price.txt", line: 2, text: "Why a digit?" }];
  const draft = { name: "draft_review", args: { ...ANSWERS, summary: "One question.", comments } };
  await restartWith({ words: ["One question"], calls: [{ name: "read_pull_request", args: {} }, draft] });
  await open();
  await goTo("#reviews");
  await main().getByText("No reviews yet").waitFor();
  await send(html_url);
  await main().getByRole("group", { name: "Comment on line 2" }).getByRole("button", { name: "Edit" }).click();
  await field("Comment on line 2").fill("Why digits?");
  await button("Comment on line 3").click();
  await field("Comment on line 3").fill("And here?");
  await button("Edit the summary").click();
  await field("Summary").fill("Two questions.");
  await settle();

  await lookAway();
  await expectText(field("Comment on line 2"), "Why digits?");
  await expectText(field("Comment on line 3"), "And here?");
  await expectText(field("Summary"), "Two questions.");
  for (const name of ["Comment on line 2", "Comment on line 3", "Summary"]) {
    await page.locator("form", { has: field(name) }).getByRole("button", { name: "Save" }).click();
    await field(name).waitFor({ state: "detached" });
  }
  await main().getByText("And here?").waitFor();
  await lookAway();
  await main().getByText("Why digits?").waitFor();
  expect(await main().getByRole("textbox").count()).toBe(0);
});

test("an answer in the user's own words stays on its card", { tags: ["SCREEN-14", "ASK-2"] }, async () => {
  addExpert("stock", "Stock");
  const option = (label: string) => ({ label, effect: "", recommended: label === "The first" });
  const choice = (question: string) => ({ question, options: ["The first", "The last"].map(option), reason: "It is." });
  const questions = [choice("Which day?"), choice("Which shelf?")];
  await restartWith({ words: ["Look"], calls: [{ name: "ask_for_decision", args: { questions } }] });
  await open();
  await send("Count the stock");
  const own = field('Another answer to "Which shelf?"');
  await page.getByText("The last").first().click();
  await own.fill("The one below");
  await settle();
  await lookAway();
  await expectText(own, "The one below");
  expect(await page.getByRole("radio", { name: "The last" }).first().isChecked()).toBe(true);
  await button("Decide all 2 like this").click();
  await page.locator(".message.user").getByText("1. The last 2. The one below").waitFor();
});

test("an answer about a pull request goes away once it is sent", { tags: ["SCREEN-14", "DEV-14"] }, async () => {
  const forge = await startFakeForge();
  const id = await publish(forge);
  await restartWith({ words: ["Done"] });
  await open();
  forge.opinions.check_runs = [FAILED];
  await check(6);
  await goTo(`#${id}`);
  const card = (name: string) => page.getByRole("region", { name });
  const told = page.locator(".message.user", { hasText: "Take three digits" });
  for (const [index, name] of ["Needs work", "Merge"].entries()) {
    const own = card(name).getByRole("textbox");
    await own.fill("Take three digits");
    await lookAway();
    await expectText(own, "Take three digits");
    await card(name).getByRole("button", { name: "Answer" }).click();
    await expect.poll(() => told.count()).toBe(index + 1);
    await settle();
    // The next one begins empty.
    await expectText(own, "");
    forge.opinions.check_runs = [PASSED];
    await check(12);
  }
});
