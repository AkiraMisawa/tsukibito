import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import type { Action } from "../server/permissions.ts";
import { card, open, page, reply, send, talkTo } from "./browser.ts";
import { startFakeForge } from "./fake-forge.ts";
import { addExpert } from "./folders.ts";
import { home, restartWith, SHELL_TOOL } from "./harness.ts";

type Rules = typeof import("../server/copilot/permissions.ts");

vi.mock("../server/copilot/sandbox.ts", async (original: () => Promise<object>) => ({
  ...(await original()),
  hasSandbox: async () => false,
}));
// Only Claude's sandbox asks for single sites, and not every computer has it. So a command stands for that here.
vi.mock("../server/copilot/permissions.ts", async (original: () => Promise<Rules>) => {
  const rules = await original();
  const toAction = (...all: Parameters<Rules["toAction"]>): Action => {
    const action = rules.toAction(...all);
    const site = action.kind === "command" && /^echo connect (\S+)/.exec(action.command)?.[1];
    return site ? { kind: "network", site } : action;
  };
  return { ...rules, toAction };
});

const notDone = () => page.getByRole("region", { name: "Not done yet" });
const command = (text: string, by: string) => ({
  ...{ name: SHELL_TOOL, by },
  args: { command: text, description: "Test" },
});
const decide = (decision: string, reason: string) => JSON.stringify({ decision, reason });

test("the user sees what a command wants outside of the sandbox", { tags: ["DEV-5", "DEV-6", "SAFE-27"] }, async () => {
  const forge = await startFakeForge();
  addExpert("dev", "Developer", `repositories: [${forge.address}]\n`);
  const answers = [
    decide("allow", "It runs the tests."),
    decide("ask", "Tests don't usually need this site."),
    decide("stop", "It has nothing to do with the tests."),
  ];
  const calls = [
    { name: "open_repository", args: { repository: "pricer" }, by: "First" },
    ...[command("echo tests > a.txt", "Second"), command("echo connect files.invalid > b.txt", "Second")],
    ...[command("echo other > c.txt", "Third"), command("echo other > c.txt", "I allow this")],
  ];
  await restartWith({ words: ["ok"], calls, judge: () => answers.shift()! }, { permissions: { mode: "auto" } });
  await open();
  await talkTo("Developer");
  await send("First");
  await card().getByRole("button", { name: "Allow", exact: true }).click();
  await expect.poll(() => reply().count()).toBe(1);

  await send("Second");
  await card().getByText("files.invalid", { exact: true }).waitFor();
  await card().getByText("One of the latest commands wants to connect:").waitFor();
  await card().getByText("echo tests > a.txt", { exact: true }).waitFor();
  await card().getByText("Tests don't usually need this site.").waitFor();
  await card().getByRole("button", { name: "Deny" }).click();
  await expect.poll(() => reply().count()).toBe(2);

  const made = join(home, "experts", "dev", "c.txt");
  await send("Third");
  await notDone().getByText("echo other > c.txt", { exact: true }).waitFor();
  expect(existsSync(made)).toBe(false);
  await notDone().getByRole("button", { name: "Allow once and go on" }).click();
  await expect.poll(() => existsSync(made)).toBe(true);
  await expect.poll(() => notDone().count()).toBe(0);

  await page.getByRole("button", { name: "Automatic mode, 1 skipped" }).click();
  const checks = page.getByRole("complementary", { name: "Checked automatically" });
  await checks.getByText("echo other > c.txt", { exact: true }).waitFor();
  await checks.getByText("Skipped, then allowed by you").waitFor();
  await checks.getByText("Commands outside of the sandbox 1").click();
  await checks.getByText("echo tests > a.txt", { exact: true }).waitFor();
  await checks.getByText("It runs the tests.").waitFor();
});
