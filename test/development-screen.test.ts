import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { card, message, open, page, person, readyToSend } from "./browser.ts";
import { startFakeForge } from "./fake-forge.ts";
import { addExpert } from "./folders.ts";
import { azure, home, restartWith, SHELL_TOOL } from "./harness.ts";

const button = (name: string) => card().getByRole("button", { name, exact: true });

async function ask(text: string): Promise<void> {
  await message().fill(text);
  await readyToSend();
  await message().press("Enter");
}

test("the user follows a change up to the pull request", { tags: ["DEV-2", "DEV-5", "DEV-7"] }, async () => {
  const forge = await startFakeForge();
  addExpert("dev", "Developer", `repositories: [${forge.address}]\n`);
  await restartWith({
    words: ["Done"],
    calls: [
      { name: "open_repository", args: { repository: "pricer" } },
      { name: SHELL_TOOL, args: { command: `echo x > "${join(home, "experts", "dev", "x.txt")}"`, description: "x", dangerouslyDisableSandbox: true } },
    ],
  });
  await open();
  await person("Developer").click();
  await ask("Start");
  await card().getByText("May I download this repository").waitFor();
  expect(await card().textContent()).toContain(forge.address);
  // Only once, because the next request gets the same.
  await button("Allow").click();
  await card().getByText("May I run this command?").waitFor();
  expect(await card().textContent()).toContain("outside of the sandbox");
  expect(await card().getByRole("button").allTextContents()).toEqual(["Allow", "Deny"]);
  await button("Deny").click();
  await page.locator(".message.assistant").getByText("Done").waitFor();

  const folder = /Folder: (.*?)\\+n/.exec(JSON.stringify(azure.requests.at(-1)!.body))![1]!;
  const copy = JSON.parse(`"${folder.replaceAll("\\\\", "\\")}"`);
  writeFileSync(join(copy, "price.txt"), "one\n2\nthree\n");
  for (const name of ["a", "b", "c"]) writeFileSync(join(copy, `${name}.txt`), `in ${name}\n`);
  await restartWith({
    words: ["Published"],
    calls: [
      {
        name: "propose_change",
        args: {
          repository: "pricer",
          title: "Round prices",
          description: "Prices were **not** rounded.",
          branch: "round-prices",
        },
      },
    ],
  });
  await ask("Go on");
  await card().getByText("May I open a pull request").waitFor();
  expect(await card().getByRole("heading").allTextContents()).toContain("Round prices");
  expect(await card().locator("strong").allTextContents()).toEqual(["not"]);
  const files = card().locator("details");
  expect(await files.locator("summary").allTextContents()).toEqual([
    ...["a.txt+1-0", "b.txt+1-0", "c.txt+1-0", "price.txt+1-1"],
  ]);
  const start = () => card().getByRole("heading").first().boundingBox();
  expect((await start())!.y).toBeGreaterThan(0);
  // Many files begin closed.
  const line = files.getByText("+2", { exact: true });
  expect(await line.isVisible()).toBe(false);
  await files.getByText("price.txt").click();
  await line.waitFor();
  await button("Allow").click();

  const link = page.getByRole("link", { name: "See the pull request" });
  await link.waitFor();
  expect(await link.getAttribute("href")).toBe(forge.pullRequests[0]!.html_url);
  await page.reload();
  await link.waitFor();
});
