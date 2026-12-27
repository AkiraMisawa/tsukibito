import { expect, test, vi } from "vitest";
import type { Unshared } from "../shared/sharing.ts";
import { open, page, person, tab } from "./browser.ts";
import { startFakeForge } from "./fake-forge.ts";
import { addExpert, write } from "./folders.ts";
import { changeSetting, get, post } from "./harness.ts";

// Git starts many processes for this, and each takes a moment on Windows.
vi.setConfig({ testTimeout: 60_000 });

const sharing = () => page.getByRole("region", { name: "Sharing", exact: true });
const button = (name: string | RegExp) => sharing().getByRole("button", { name });
const file = (path: string) => sharing().getByRole("checkbox", { name: path });

/** Names the repository in the settings and waits until it has come in. */
const use = async (address: string) => {
  await changeSetting("sharing.repository", address);
  await expect.poll(() => get("/api/sharing")).toMatchObject({ updatedAt: expect.any(String) });
};

const openExpert = async (name: string) => {
  await open();
  await person(name).click();
  await tab("Settings").click();
  await page.getByText("What it takes care of").waitFor();
};

test("the user chooses files of an expert and gets to the pull request", { tags: ["SHARE-7", "SHARE-8", "SHARE-9"] }, async () => {
  const forge = await startFakeForge();
  addExpert("stock", "Stock keeper");
  write("experts/stock/knowledge/facts.md", "Ask kim@example.com\n");
  await openExpert("Stock keeper");
  // Without a repository there is nobody to share with.
  expect(await sharing().count()).toBe(0);

  await use(forge.address);
  await page.reload();
  await sharing().getByText("Only you have this expert.").waitFor();
  await button("Choose what to share…").click();
  const facts = file("stock/knowledge/facts.md");
  expect(await facts.isChecked()).toBe(true);
  expect(await file("stock/EXPERT.md").isDisabled()).toBe(true);
  await sharing().getByText("This looks personal: kim@example.com").waitFor();
  await sharing().getByText("stock/knowledge/facts.md", { exact: true }).click();
  await sharing().getByText("+Ask kim@example.com").waitFor();
  await facts.click();
  await button("Open a pull request with 3 files").click();

  const link = sharing().getByRole("link", { name: "See the pull request" });
  await link.waitFor();
  const [pullRequest] = forge.pullRequests;
  expect(await link.getAttribute("href")).toBe(pullRequest!.html_url);
  expect(await forge.read(pullRequest!.head, "stock/EXPERT.md")).toContain("Stock keeper");
  expect(await forge.read(pullRequest!.head, "stock/knowledge/facts.md")).toBeNull();

  // Another file goes into the same pull request, once it changed again.
  await button("Choose what to share…").click();
  expect(await file("stock/EXPERT.md").isChecked()).toBe(false);
  write("experts/stock/knowledge/facts.md", "Ask the team\n");
  await button("Add 1 file to the pull request").click();
  await page.getByText("The files of this expert have changed in the meantime.").waitFor();
  await button("Choose what to share…").click();
  await button("Add 1 file to the pull request").click();
  await sharing().getByText("The pull request has everything").waitFor();
  expect(await button("Choose what to share…").count()).toBe(0);
  expect(await forge.read(pullRequest!.head, "stock/knowledge/facts.md")).toBe("Ask the team\n");
  expect(await page.getByText("have changed in the meantime").count()).toBe(0);
});

test("the page says when the others have everything", { tags: ["SHARE-7", "SHARE-10"] }, async () => {
  const forge = await startFakeForge();
  addExpert("stock", "Stock keeper");
  await use(forge.address);
  const { version, files } = await get<Unshared>("/api/experts/stock/unshared");
  await post("/api/experts/stock/propose", { version, paths: files.map(({ path }) => path) });
  await openExpert("Stock keeper");
  await sharing().getByRole("link", { name: "See the pull request" }).waitFor();
  await forge.merge();
  await page.getByRole("navigation", { name: "tsukibito and the experts" }).getByRole("link", { name: "Settings" }).click();
  await page.getByRole("region", { name: "Repository with shared experts" }).getByRole("button", { name: "Update now" }).click();
  await expect.poll(async () => (await get<{ shared: boolean }[]>("/api/experts"))[0]!.shared).toBe(true);
  await person("Stock keeper").click();
  await tab("Settings").click();
  await sharing().getByText("The others have everything that is here.").waitFor();
  expect(await button("Choose what to share…").count()).toBe(0);
});

test("the page names the branch if there is no pull request", { tags: ["SHARE-7"] }, async () => {
  const forge = await startFakeForge({
    refuses: "Only from forks",
    files: { "stock/EXPERT.md": "---\nname: Stock\ndescription: Shared\n---\n\nCount.\n" },
  });
  addExpert("stock", "Own stock");
  await use(forge.address);
  await openExpert("Own stock");
  await sharing().getByText("The others don't have 4 files as they are here.").waitFor();
  await sharing().getByText("your own version counts").waitFor();
  await button("Choose what to share…").click();
  await button("Cancel").click();
  await button("Choose what to share…").click();
  await button("Open a pull request with 4 files").click();
  const link = sharing().getByRole("link", { name: "Open a pull request there" });
  expect(await link.getAttribute("href")).toBe("https://forge.invalid/new");
  await sharing().getByText(/The files are in the branch tsukibito\/stock-.*Only from forks/).waitFor();
});
