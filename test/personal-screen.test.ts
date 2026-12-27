import { expect, test } from "vitest";
import { open, page, person, tab } from "./browser.ts";
import { startFakeForge } from "./fake-forge.ts";
import { addExpert } from "./folders.ts";
import { changeSetting } from "./harness.ts";

const setting = (name: string) => page.getByRole("region", { name, exact: true });
const repository = () => setting("Your own repository");

const openSettings = async () => {
  await open();
  await page.getByRole("link", { name: "Settings" }).click();
};

test("the page gets the settings from the repository and leads to what isn't merged", { tags: ["OWN-1", "OWN-2", "OWN-4"] }, async () => {
  const forge = await startFakeForge();
  await forge.commit({ "config.json": `{ "defaultEffort": "high" }\n` });
  await openSettings();
  const effort = setting("Effort").getByRole("combobox");
  expect(await effort.inputValue()).toBe("");
  await repository().getByRole("textbox").fill(forge.address);
  await repository().getByRole("textbox").press("Enter");

  await repository().getByText("Everything is saved as of").waitFor();
  await expect.poll(() => effort.inputValue()).toBe("high");
  await repository().getByText(/The ones of this computer are now in .*replaced/).waitFor();
  // The settings have got the address of the repository.
  const link = repository().getByRole("link", { name: "Merge them in the pull request" });
  await link.waitFor();
  expect(await link.getAttribute("href")).toBe(forge.pullRequests[0]!.html_url);
  expect(await forge.read("main", "config.json")).not.toContain(forge.address);
  expect(await forge.read("tsukibito", "config.json")).toContain(forge.address);

  await setting("Port").getByRole("spinbutton").fill("5000");
  await setting("Port").getByRole("spinbutton").press("Enter");
  await setting("Port").getByText("Saved").waitFor();
  await repository().getByRole("button", { name: "Update now" }).click();
  await expect.poll(() => forge.read("tsukibito", "config.json")).toContain("5000");
});

test("the page of an expert keeps it on this computer", { tags: ["OWN-6"] }, async () => {
  const forge = await startFakeForge({ refuses: "Not for you" });
  addExpert("stock", "Stock keeper");
  await open();
  await person("Stock keeper").click();
  await tab("Settings").click();
  await page.getByText("What it takes care of").waitFor();
  const choice = page.getByRole("switch", { name: "Keep it on this computer only" });
  // Without a repository there is nothing to choose.
  expect(await choice.count()).toBe(0);

  await changeSetting("personalRepository", forge.address);
  await expect.poll(() => forge.read("tsukibito", "experts/stock/EXPERT.md")).toContain("Stock keeper");
  await page.reload();
  await choice.click();
  await expect.poll(() => choice.getAttribute("aria-checked")).toBe("true");
  await openSettings();
  await repository().getByRole("button", { name: "Update now" }).click();
  await expect.poll(() => forge.read("tsukibito", "experts/stock/EXPERT.md")).toBeNull();
  await repository().getByText("Everything is saved as of").waitFor();
  await repository().getByText(/couldn't open a pull request for them: .*Not for you/).waitFor();
  await repository().getByRole("link", { name: "Look at them and merge" }).waitFor();
});
