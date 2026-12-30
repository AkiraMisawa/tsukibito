import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import type { Allowed } from "../shared/permissions.ts";
import type { KnownWay } from "../shared/knownWays.ts";
import type { Solution } from "../shared/solutions.ts";
import { card, message, open, page, person, readyToSend, reply, talkTo } from "./browser.ts";
import { copies, startFakeForge } from "./fake-forge.ts";
import { addExpert, write } from "./folders.ts";
import { get, restartWith } from "./harness.ts";

const button = (name: string) => card().getByRole("button", { name, exact: true });
const wish = (by: string, kind: string, target: string, reason: string) => ({
  by,
  name: "ask_for_access",
  args: { repository: "pricer", kind, target, reason },
});

async function ask(text: string): Promise<void> {
  await message().fill(text);
  await readyToSend();
  await message().press("Enter");
}

test("the user answers what an expert asks for and takes it back", { tags: ["DEV-22", "DEV-24", "DEV-25"] }, async () => {
  const folder = mkdtempSync(join(homedir(), ".tsukibito-test-"));
  onTestFinished(() => rmSync(folder, { recursive: true }));
  const calendars = join(folder, "calendars");
  mkdirSync(calendars);
  const forge = await startFakeForge();
  addExpert("dev", "Developer", `repositories: [${forge.address}]\n`);
  const calls = [
    { by: "First step", name: "open_repository", args: { repository: "pricer" } },
    wish("Second step", "folder", calendars, "The tests read the holidays there."),
    wish("Third step", "command", "npm run test:screen", "The tests start a server."),
    wish("Fourth step", "command", "git push", "It has to get out."),
    wish("Fifth step", "command", "npm run test:screen", "The tests start a server."),
  ];
  await restartWith({ words: ["Fine"], calls });
  await open();
  await talkTo("Developer");
  await ask("First step");
  await button("Allow").click();
  await reply().waitFor();

  await ask("Second step");
  await card().getByRole("heading", { name: "May the expert read this folder?" }).waitFor();
  await card().getByText(calendars).waitFor();
  await card().getByText("Reason in the words of the expert").waitFor();
  await card().getByText("The tests read the holidays there.").waitFor();
  expect(await card().getByRole("button").allTextContents()).toEqual([
    "Allow for this request",
    "Always allow in this repository",
    "Deny",
    "Say why not",
  ]);
  await button("Allow for this request").click();
  const opened = page.locator(".opened");
  await opened.getByText("(allowed by you)").waitFor();
  expect(await opened.textContent()).toContain(`Commands can read ${calendars}`);
  expect(await get<Allowed[]>("/api/permissions")).toEqual([]);
  await reply().nth(1).waitFor();

  await ask("Third step");
  await card().getByRole("heading", { name: "May I run this command outside of the sandbox?" }).waitFor();
  // The folder of the copy says nothing to the user.
  expect(await card().locator("pre").textContent()).toBe("npm run test:screen");
  expect(await card().textContent()).not.toContain(basename(join(copies()[0]!, "..")));
  await card().getByText(/^"Always" holds only for exactly this command in .*\/acme\/pricer/).waitFor();
  await button("Always allow in this repository").click();
  await opened.nth(1).getByText("Can run outside of the sandbox: npm run test:screen (allowed by you)").waitFor();
  await reply().nth(2).waitFor();

  await ask("Fourth step");
  await card().getByText("You are asked about this each time").waitFor();
  expect(await card().getByRole("button").allTextContents()).toEqual(["Allow", "Deny", "Say why not"]);
  await button("Deny").click();
  await reply().nth(3).waitFor();

  await page.locator('[href="#settings"]').click();
  await page.getByRole("button", { name: "Permissions", exact: true }).click();
  const list = page.locator("details").filter({ has: page.locator("summary").getByText(/\/acme\/pricer$/) });
  await list.locator("summary").click();
  const entry = list.getByRole("listitem").filter({ hasText: "npm run test:screen" });
  await entry.getByText(/^Runs outside of the sandbox · Since .*, used once/).waitFor();
  await list.getByRole("button", { name: "Take back npm run test:screen" }).click();
  await entry.getByText("Taken back", { exact: true }).waitFor();
  expect(await get<Allowed[]>("/api/permissions")).toEqual([]);
  await list.getByRole("button", { name: "Allow npm run test:screen again" }).click();
  await entry.getByText("Taken back", { exact: true }).waitFor({ state: "hidden" });
  expect(await get<Allowed[]>("/api/permissions")).toMatchObject([
    { kind: "command", repository: expect.stringMatching(/\/acme\/pricer$/) },
  ]);
  await list.getByRole("button", { name: "Take back npm run test:screen" }).click();
  await entry.getByText("Taken back", { exact: true }).waitFor();

  await person("Developer").click();
  await ask("Fifth step");
  await card().getByRole("heading", { name: "May I run this command outside of the sandbox?" }).waitFor();
});

test("the user sees what was learned and has it forgotten", { tags: ["DEV-29"] }, async () => {
  const at = new Date().toISOString();
  const about = { repository: "forge.example.com/acme/pricer", since: at, last: at };
  const solutions = [
    { id: "a", kind: "program", program: "npm", ...about, uses: 4 },
    { id: "b", kind: "instead", command: "uv run pytest", instead: "UV_CACHE_DIR=.uv uv run pytest", ...about, model: "gpt-6-luna", uses: 1 },
    { id: "c", kind: "outside", command: "npm run test:screen", ...about, uses: 2 },
    { id: "d", kind: "site", command: "npm ci", target: "registry.npmjs.org", ...about, uses: 2 },
    { id: "e", kind: "program", program: "just", ...about, repository: "forge.example.com/acme/tools", uses: 2 },
  ];
  write("solutions.json", JSON.stringify(solutions));
  await restartWith({ words: ["Fine"] });
  await open();
  await page.locator('[href="#settings"]').click();
  await page.getByRole("button", { name: "Permissions", exact: true }).click();
  await page.locator("summary").getByText("Learned on this computer").click();
  const list = page.getByRole("region", { name: "forge.example.com/acme/pricer" });
  // The list comes after the page.
  await list.getByText("registry.npmjs.org").waitFor();
  const texts = (await list.getByRole("listitem").allTextContents()).join("\n");
  for (const text of [
    /npm.*Its own folder is opened before the work begins.*Helped 4 times/,
    /UV_CACHE_DIR=\.uv uv run pytest.*Can run instead of uv run pytest.*Helped once.*Found by gpt-6-luna/,
    /npm run test:screen.*Experts ask at once to run it outside of the sandbox/,
    /registry\.npmjs\.org.*Experts ask at once to reach it, for npm ci/,
  ]) {
    expect(texts).toMatch(text);
  }
  await list.getByRole("button", { name: "Forget registry.npmjs.org" }).click();
  await list.getByText("registry.npmjs.org").waitFor({ state: "hidden" });
  expect(await list.getByRole("listitem").count()).toBe(3);
  await expect.poll(async () => (await get<Solution[]>("/api/solutions")).map(({ id }) => id)).toEqual(["a", "b", "c", "e"]);
});

test("the user sees how changes were verified and has a way forgotten", { tags: ["DEV-48"] }, async () => {
  const at = new Date().toISOString();
  const about = { repository: "forge.example.com/acme/pricer", since: at, last: at };
  const ways = [
    { id: "a", what: "It isn't slower", how: "Time 200 runs", commands: ["node time.mjs"], isUsersWay: true, ...about, uses: 3 },
    { id: "b", what: "The prices stay", how: "a comparison", commands: ["node compare.mjs"], ...about, uses: 1 },
  ];
  write("known-ways.json", JSON.stringify(ways));
  await restartWith({ words: ["Fine"] });
  await open();
  await page.locator('[href="#settings"]').click();
  await page.getByRole("button", { name: "Permissions", exact: true }).click();
  await page.locator("summary").getByText("How changes were verified").click();
  const rows = page.getByRole("region", { name: "forge.example.com/acme/pricer" }).getByRole("listitem");
  await expect.poll(() => rows.count()).toBe(2);
  const [own, other] = (await rows.allTextContents()) as [string, string];
  expect(own).toMatch(/Time 200 runs.*Said by you.*Last for "It isn't slower".*node time\.mjs.*Helped 3 times/);
  expect(other).toMatch(/a comparison.*Last for "The prices stay".*node compare\.mjs.*Helped once/);
  expect(other).not.toContain("Said by you");
  await rows.getByRole("button", { name: "Forget a comparison" }).click();
  await expect.poll(() => rows.count()).toBe(1);
  await expect.poll(async () => (await get<KnownWay[]>("/api/known-ways")).map(({ id }) => id)).toEqual(["a"]);
});
