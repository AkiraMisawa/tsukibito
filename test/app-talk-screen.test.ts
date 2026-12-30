import type { Locator } from "playwright-core";
import { beforeEach, expect, test } from "vitest";
import type { Step } from "../server/appDesk.ts";
import type { Project } from "../shared/projects.ts";
import type { SettingsView } from "../shared/settings.ts";
import type { Triggers } from "../shared/triggers.ts";
import { message, open, page, readyToSend } from "./browser.ts";
import { addExpert } from "./folders.ts";
import { get, patch, post, restartWith } from "./harness.ts";

// The user has tsukibito change the app, on the screen.

const main = () => page.getByRole("main");
const change = (name: string) => main().getByRole("listitem").filter({ hasText: name });
const facts = (name: string) => change(name).locator(".facts > span").allTextContents();
const undo = (name: string) => change(name).getByRole("button", { name: "Undo" });
const size = () => page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
const projects = () => get<Project[]>("/api/projects");

beforeEach(async () => {
  addExpert("stock", "Stock");
  addExpert("sales", "Sales");
  const when = { kind: "schedule", time: "18:00", days: [1, 5] };
  await post("/api/triggers", { expert: "stock", title: "Count the pears", message: "Count", when, maxTokens: 1000, maxRunsPerDay: 2, enabled: true });
  await post("/api/projects", { name: "Move", instructions: "Be brief\nWrite in English" });
});

/** The user writes something, and tsukibito takes these steps. */
async function say(text: string, ...steps: Step[]): Promise<void> {
  await restartWith({ words: ["All right."], calls: [{ name: "operate_app", args: { steps } }] });
  await open();
  await message().fill(text);
  await readyToSend();
  await message().press("Enter");
}

test("the app changes at once, and each change can be undone", { tags: ["OP-1", "OP-2"] }, async () => {
  await say(
    "Count the pears at half past eight from now on, make the text larger, and Friday is off",
    { do: "set_time_of_trigger", to: "pears", value: "08:30" },
    { do: "change_setting", to: "appearance.fontSize", value: "18" },
    { do: "change_setting", to: "brief.notify", value: "false" },
    { do: "add_day_off", to: "2027-01-15" },
    { do: "take_from_project", to: "move", value: "sales" },
    { do: "pause_all_triggers" },
  );
  await main().getByText("All right.").waitFor();
  await change("Count the pears").getByText("Start").waitFor();
  expect(await facts("Count the pears")).toEqual(["Mon, Fri at 18:00 → Mon, Fri at 08:30"]);
  expect(await facts("Size of the text")).toEqual(["14 → 18"]);
  expect(await facts("Notify you when the day begins")).toEqual(["on → off"]);
  expect(await facts("Move")).toEqual(["all experts → Stock"]);
  await change("Fri, Jan 15").getByText("Day off").waitFor();
  await change("All automatic work").getByText("Paused").waitFor();
  await expect.poll(size).toBe("18px");

  await undo("Size of the text").click();
  await change("Size of the text").getByText("Undone").waitFor();
  await expect.poll(size).toBe("14px");
  expect((await get<SettingsView>("/api/settings")).values).toMatchObject({ brief: { notify: false } });
  await undo("All automatic work").click();
  await change("All automatic work").getByText("Undone").waitFor();
  expect((await get<Triggers>("/api/triggers")).paused).toBe(false);
  // A reload shows the same.
  await page.reload();
  await change("Size of the text").getByText("Undone").waitFor();
  await undo("Count the pears").waitFor();
  await change("Move").getByRole("link", { name: "Move" }).click();
  await page.getByRole("heading", { name: "Move" }).waitFor();
});

test("a change doesn't look undone while the screen still has what was there before", { tags: ["OP-2", "TASK-26"] }, async () => {
  const task = { title: "Count the plums", minutes: 60, asker: "", due: null, dueTime: null, start: null, day: null, source: "", project: null };
  await post("/api/tasks", task);
  const steps = [
    { do: "change_setting", to: "appearance.fontSize", value: "18" },
    { do: "switch_off_trigger", to: "pears" },
  ];
  const calls = [
    { name: "operate_app", args: { steps } },
    { name: "manage_tasks", args: { changes: [{ task: "plums", minutes: 30 }] } },
  ];
  await restartWith({ words: ["All right."], calls });
  await open();
  await message().fill("Make the text larger, nobody counts pears any more, and the plums take half an hour");
  await readyToSend();
  let release = () => {};
  const isHeld = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/(settings|triggers|tasks)$/, async (route) => {
    await isHeld;
    await route.continue();
  });
  await message().press("Enter");
  await main().getByText("All right.").waitFor();
  const labels = () => main().locator(".edits p:first-child > .dim").allTextContents();
  expect(await labels()).toEqual(["Setting", "Switched off", "Changed"]);
  expect(await main().getByRole("button", { name: "Undo" }).count()).toBe(0);
  release();
  for (const name of ["Size of the text", "Count the pears", "Count the plums"]) await undo(name).waitFor();
  expect(await labels()).toEqual(["Setting", "Switched off", "Changed"]);
});

test("a card shows what would change before it does", { tags: ["OP-3"] }, async () => {
  await say(
    "Drop the pears, and in Move everybody writes in French",
    { do: "delete_trigger", to: "pears" },
    { do: "set_rules", to: "move", value: "Be brief\nWrite in French" },
    { do: "set_expert_effort", to: "stock", value: "high" },
  );
  const card = page.getByRole("region", { name: "Question" });
  await card.getByRole("heading", { name: "May I change this in the app?" }).waitFor();
  await card.getByRole("listitem").filter({ hasText: "Count the pears" }).getByText("Delete", { exact: true }).waitFor();
  const rules = await card.locator(".lines").textContent();
  expect(rules!.trimEnd().split("\n")).toEqual([" Be brief", "-Write in English", "+Write in French"]);
  await card.getByRole("listitem").filter({ hasText: "Stock" }).getByText("High").waitFor();
  expect((await projects())[0]!.instructions).toBe("Be brief\nWrite in English");
  // Neither for the conversation nor for good
  expect(await card.getByRole("button").allTextContents()).toEqual(["Allow", "Deny", "Say why not"]);
  await card.getByRole("button", { name: "Allow", exact: true }).click();

  await main().getByText("All right.").waitFor();
  await change("Count the pears").getByText("Deleted").waitFor();
  expect(await undo("Count the pears").count()).toBe(0);
  await undo("Move").click();
  await change("Move").getByText("Undone").waitFor();
  expect((await projects())[0]!.instructions).toBe("Be brief\nWrite in English");
});

test("a card shows what else would be done, with names instead of ids", { tags: ["OP-8", "OP-9"] }, async () => {
  const standard = { name: "Safe code", items: ["No passwords", "Tests for every change"], repositories: null };
  const project = { name: "Fruit", goal: "Sold by May", experts: ["sales"], notifyManager: false, notifyRequests: "needed" };
  await say(
    "Reviews should look for passwords and tests. And make a project for the fruit",
    { do: "more", to: "POST /api/standards", value: JSON.stringify(standard) },
    { do: "more", to: "POST /api/projects", value: JSON.stringify(project) },
    { do: "set_goal", to: "move", value: "Done by May" },
  );
  const card = page.getByRole("region", { name: "Question" });
  const lines = (list: Locator, name: string) => list.getByRole("listitem").filter({ hasText: name }).locator("p").allTextContents();
  await card.getByText("Safe code").waitFor();
  const adding = ["Name Safe code", "What must hold No passwords, Tests for every change", "Repositories all"];
  expect(await lines(card, "Safe code")).toEqual(["Add a standard for reviews", ...adding]);
  const making = ["Name Fruit", "Goal Sold by May", "Experts Sales", "Notifications of tsukibito off", "Notifications of requests only if I am needed"];
  expect(await lines(card, "Fruit")).toEqual(["Create a project", ...making]);
  // What could be undone waits with the rest.
  expect(await projects()).toMatchObject([{ name: "Move", goal: "" }]);
  await card.getByRole("button", { name: "Allow", exact: true }).click();

  await main().getByText("All right.").waitFor();
  expect(await lines(main(), "Safe code")).toEqual(["Done Add a standard for reviews", ...adding]);
  await undo("Done by May").waitFor();
  expect((await projects()).map(({ name, goal }) => [name, goal])).toEqual([["Fruit", "Sold by May"], ["Move", "Done by May"]]);
  await page.getByRole("link", { name: "Fruit" }).waitFor();
});

test("there is no Undo once something has changed again", { tags: ["OP-2"] }, async () => {
  await say("Move is done by May", { do: "set_goal", to: "move", value: "Done by May" });
  await undo("Move").waitFor();
  expect(await facts("Move")).toEqual(["none → Done by May"]);
  // Somewhere else, just before the press arrives. The screen here doesn't know it yet.
  await page.route("**/api/operations/undo", async (route) => {
    const [project] = await projects();
    await patch(`/api/projects/${project!.id}`, { goal: "Done by June" });
    await route.continue();
  });
  await undo("Move").click();
  await page.getByText("This has changed again since").waitFor();
  expect((await projects())[0]!.goal).toBe("Done by June");
  await expect.poll(() => undo("Move").count()).toBe(0);
});
