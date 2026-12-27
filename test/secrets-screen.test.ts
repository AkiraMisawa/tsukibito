import { expect, test } from "vitest";
import { message, open, page, person, reply, send, tab } from "./browser.ts";
import { startFakeForge } from "./fake-forge.ts";
import { addExpert, write } from "./folders.ts";
import { azure, changeSetting, get } from "./harness.ts";

const secrets = () => page.getByRole("region", { name: "Secrets", exact: true });
const entries = () => secrets().getByRole("list").getByRole("listitem");
const lastBody = () => JSON.stringify(azure.requests.at(-1)!.body);

test("the user sees what was kept back, and says what is no secret", { tags: ["SAFE-15"] }, async () => {
  await open();
  await send("Where is password=abc12345 used?");
  await reply().waitFor();
  expect(lastBody()).not.toContain("abc12345");
  await page.getByRole("link", { name: "1 secret kept back" }).click();

  // It goes to the place, and not to the beginning of the settings.
  await expect.poll(async () => (await secrets().boundingBox())!.y).toBeLessThan(300);
  await entries().getByText("Password hidden").waitFor();
  expect(await secrets().textContent()).not.toContain("abc12345");
  await entries().getByRole("button", { name: "Not a secret" }).click();
  await entries().getByText("No secret, so it passes now").waitFor();
  await entries().getByRole("link").click();

  await message().fill("And now?");
  await message().press("Enter");
  await expect.poll(lastBody).toContain("abc12345");
  await expect.poll(() => reply().count()).toBe(2);
  await page.getByRole("link", { name: "1 secret kept back" }).click();
  await entries().getByRole("button", { name: "Undo" }).click();
  await entries().getByText("Password hidden").waitFor();
});

test("the list shows a few, and all on demand", { tags: ["SAFE-15"] }, async () => {
  await open();
  await page.getByRole("link", { name: "Settings" }).click();
  await secrets().getByText("Nothing yet.").waitFor();
  await page.getByRole("link", { name: "tsukibito", exact: true }).click();
  await send(["one", "two", "six", "ten", "red", "tea"].map((word) => `password=${word}12345`).join("\n"));
  await reply().waitFor();
  await page.getByRole("link", { name: "6 secrets kept back" }).click();
  await expect.poll(() => entries().count()).toBe(5);
  await secrets().getByRole("button", { name: "Show all 6" }).click();
  await expect.poll(() => entries().count()).toBe(6);

  await page.getByRole("searchbox").fill("kept back");
  await expect.poll(() => secrets().count()).toBe(0);
  await page.getByRole("searchbox").fill("private keys");
  await secrets().waitFor();
});

test("a file with a secret can't be chosen for others", { tags: ["SAFE-14"] }, async () => {
  const forge = await startFakeForge();
  addExpert("stock", "Stock keeper");
  write("experts/stock/knowledge/facts.md", "password: S3cr3t-Pa55\n");
  await changeSetting("sharing.repository", forge.address);
  await expect.poll(() => get("/api/sharing")).toMatchObject({ updatedAt: expect.any(String) });
  await open();
  await person("Stock keeper").click();
  await tab("Settings").click();
  const sharing = page.getByRole("region", { name: "Sharing", exact: true });
  await sharing.getByRole("button", { name: "Choose what to share…" }).click();
  await sharing.getByText("There seems to be a password or a key in it").waitFor();
  const facts = sharing.getByRole("checkbox", { name: "stock/knowledge/facts.md" });
  expect([await facts.isChecked(), await facts.isDisabled()]).toEqual([false, true]);
  await sharing.getByRole("button", { name: "Open a pull request with 3 files" }).waitFor();

  await sharing.getByRole("link", { name: "Open the settings" }).click();
  await entries().getByText("Password not sent").waitFor();
  await entries().getByRole("button", { name: "Not a secret" }).click();
  await entries().getByText("No secret, so it passes now").waitFor();
  await page.goBack();
  await sharing.getByRole("button", { name: "Choose what to share…" }).click();
  await sharing.getByRole("button", { name: "Open a pull request with 4 files" }).click();
  await sharing.getByRole("link", { name: "See the pull request" }).waitFor();
});
