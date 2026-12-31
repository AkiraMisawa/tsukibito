import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { placeOf } from "../server/repositoryAddress.ts";
import { card, message, open, page, readyToSend, reply, talkTo } from "./browser.ts";
import { ANSWERS, copies, startFakeForge } from "./fake-forge.ts";
import { addExpert } from "./folders.ts";
import { FIRST, home, host, post, restartWith, settle, SHELL_TOOL } from "./harness.ts";
import { check, propose, publish, RIGHT, verifyChange } from "./published.ts";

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
  await talkTo("Developer");
  await ask("Start");
  await card().getByText("May I download this repository").waitFor();
  expect(await card().textContent()).toContain(forge.address);
  // Only once, because the next request gets the same.
  await button("Allow").click();
  await card().getByText("May I run this command?").waitFor();
  expect(await card().textContent()).toContain("outside of the sandbox");
  expect(await card().getByRole("button").allTextContents()).toEqual(["Allow", "Deny", "Say why not"]);
  await button("Deny").click();
  // The expert looks for another way before it ends, so it says this twice.
  await settle();
  await page.locator(".message.assistant").getByText("Done").first().waitFor();

  const [copy] = copies() as [string];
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
          ...ANSWERS,
        },
      },
    ],
  });
  await verifyChange(new URL(page.url()).hash.slice(1), copy);
  await ask("Go on");
  await card().getByText("May I open a pull request").waitFor();
  const verified = card().getByRole("region", { name: "What was verified" });
  expect(await verified.innerText()).toMatch(/^Verified 1\/1\s+It took 2 s\s+The prices are right\s+2 passed$/);
  // The evidence stands beside the conversation.
  await verified.getByRole("button", { name: RIGHT }).click();
  await page.getByRole("complementary", { name: "Evidence" }).getByText("npm test", { exact: true }).waitFor();
  expect(await card().getByRole("heading").allTextContents()).toContain("Round prices");
  expect(await card().locator("strong").allTextContents()).toEqual(["not", "own file"]);
  // What the expert says about the standards comes before the files, and stays on this computer.
  await card().getByText("1 broken").waitFor();
  await card().getByText("The price is not the job of this file.").waitFor();
  const files = card().locator(".changed-files details");
  expect(await files.locator("summary").allTextContents()).toEqual([
    ...["Aa.txt +1 −0Seen", "Ab.txt +1 −0Seen", "Ac.txt +1 −0Seen", "Mprice.txt +1 −1Seen"],
  ]);
  const start = () => card().getByRole("heading").first().boundingBox();
  expect((await start())!.y).toBeGreaterThan(0);
  // Many files begin closed.
  const line = files.locator("[data-line]", { hasText: /^2$/ });
  expect(await line.count()).toBe(0);
  await files.getByText("price.txt").click();
  await line.waitFor();
  // Nothing is drawn for those that stay closed, because there can be hundreds.
  expect(await files.first().locator(".content").count()).toBe(0);
  await button("Allow").click();

  const link = page.getByRole("link", { name: "See the pull request" });
  await link.waitFor();
  expect(await link.getAttribute("href")).toBe(forge.pullRequests[0]!.html_url);
  await page.reload();
  await link.waitFor();
});

test("the user lets changes to a repository out for good", { tags: ["DEV-15", "DEV-17"] }, async () => {
  const forge = await startFakeForge();
  const id = await publish(forge);
  const place = `${new URL(forge.address).host}/acme/pricer`;
  const change = async (price: string) => {
    await settle();
    writeFileSync(join(copies()[0]!, "price.txt"), price);
    const calls = [propose({ title: `Price of ${price}`, description: "As asked", branch: "round" })];
    await restartWith({ words: [`Now ${price}`], calls });
    await verifyChange(id);
  };
  await change("2");
  await open();
  await page.evaluate((id) => (location.hash = `#${id}`), id);
  const line = page.locator(".on-comments");
  await line.getByText("It asks before it publishes.").waitFor();
  await ask("Two");
  await card().getByText(`"Always" holds for all pull requests of experts to ${place}`).waitFor();
  expect(await card().locator(".choices").getByRole("button").allTextContents()).toEqual(["Allow", "Always allow", "Deny", "Say why not"]);
  await button("Always allow").click();
  await reply().getByText("Now 2").waitFor();
  await line.getByText("Verified changes go out unasked.").waitFor();
  expect(await page.getByText("Published without asking you").count()).toBe(0);

  await change("3");
  await page.reload();
  await ask("Three");
  await reply().getByText("Now 3").waitFor();
  const published = page.locator(".published").filter({ hasText: "Price of 3" });
  const more = published.getByText("Published without asking you, as you have allowed for this repository");
  await more.waitFor();
  expect(await more.textContent()).toContain("1 broken");
  expect(await published.getByText("The price is not the job of this file.").isVisible()).toBe(false);
  await more.click();
  await published.getByText("The price is not the job of this file.").waitFor();
  const verified = published.getByRole("region", { name: "What was verified" });
  expect(await verified.getByRole("listitem").allInnerTexts()).toEqual([expect.stringMatching(/^The prices are right\s+2 passed$/)]);
});

test("the user has conflicts resolved, and sees which files had some", { tags: ["DEV-11", "DEV-12", "DEV-18"] }, async () => {
  const forge = await startFakeForge();
  const id = await publish(forge);
  const others = Object.fromEntries(["a", "b", "c", "d"].map((name) => [`${name}.txt`, `in ${name}\n`]));
  await forge.commit({ ...others, "price.txt": "one\ntwo\n3\n" });
  await check(6);
  await restartWith({ words: ["Resolved"], calls: [{ name: "update_copy", args: { repository: "pricer" } }] });
  const loaded = Promise.withResolvers<void>();
  await page.route("**/api/models", async (route) => {
    await loaded.promise;
    await route.continue();
  });
  await open();
  await page.getByRole("navigation").getByRole("link", { name: "Developer" }).click();
  const needy = page.getByRole("region", { name: "Needs work" });
  await needy.getByText("Has conflicts").waitFor();
  // Before the models are there, a press would be lost.
  const fix = needy.getByRole("button", { name: "Have Developer look at it" });
  expect(await fix.isDisabled()).toBe(true);
  loaded.resolve();
  await fix.click();
  await page.locator(".message.assistant").getByText("Resolved").waitFor();
  await needy.waitFor({ state: "detached" });

  const [copy] = copies() as [string];
  writeFileSync(join(copy, "price.txt"), "1\n3\n");
  for (const name of ["e", "f", "g"]) writeFileSync(join(copy, `${name}.txt`), `in ${name}\n`);
  const change = { title: "Take in main", description: "Both sides changed the prices", branch: "round" };
  await restartWith({ words: ["Published"], calls: [propose(change)] });
  await verifyChange(id);
  await ask("Publish it");
  await card().getByText("Both sides had changed the same place in price.txt").waitFor();
  await card().getByText("takes in what others have merged into main").waitFor();
  // What others have changed isn't part of it. Only the file with the conflict begins open.
  const files = card().locator(".changed-files details");
  expect(await files.locator("summary .path").allTextContents()).toEqual(["e.txt ", "f.txt ", "g.txt ", "price.txt "]);
  expect(await card().locator(".changed-files details[open] .path").allTextContents()).toEqual(["price.txt "]);
  await button("Allow").click();
  await page.locator(".published").getByText("Take in main").waitFor();
  expect(await forge.read(forge.pullRequests[0]!.head, "price.txt")).toBe("1\n3\n");
});

test("where the user always allows changes, they still see which files had conflicts", { tags: ["DEV-17", "DEV-18"] }, async () => {
  const forge = await startFakeForge();
  const id = await publish(forge);
  await post("/api/permissions", [{ kind: "repository", target: placeOf(forge.address) }]);
  await forge.commit({ "price.txt": "one\ntwo\n3\n" });
  await restartWith({ words: ["Resolved"], calls: [{ name: "update_copy", args: { repository: "pricer" } }] });
  await post(`/api/chats/${id}/messages`, { text: "Take in main", model: FIRST });
  await settle();

  writeFileSync(join(copies()[0]!, "price.txt"), "1\n3\n");
  const change = { title: "Take in main", description: "Both sides changed the prices", branch: "round" };
  await restartWith({ words: ["Published"], calls: [propose(change)] });
  await verifyChange(id);
  await open();
  await page.evaluate((id) => (location.hash = `#${id}`), id);
  await ask("Publish it");
  const published = page.locator(".published").filter({ hasText: "Take in main" });
  await published.getByText("Both sides had changed the same place in price.txt. Check how that is resolved.").waitFor();
  expect(await forge.read(forge.pullRequests[0]!.head, "price.txt")).toBe("1\n3\n");
});

test("the user sees first what isn't verified of a change", { tags: ["DEV-17", "DEV-27"] }, async () => {
  const forge = await startFakeForge();
  const id = await publish(forge);
  await post("/api/permissions", [{ kind: "repository", target: placeOf(forge.address) }]);
  writeFileSync(join(copies()[0]!, "price.txt"), "2\n");
  const left = "The **batch** of the night, which this computer doesn't reach.";
  await restartWith({ words: ["Done"], calls: [propose({ title: "Two", description: "As asked", branch: "round", not_verified: left })] });
  await verifyChange(id);
  const { conditions } = await host.agent;
  const wanted = ["The page shows the prices", "The calculation doesn't get slower"];
  conditions.name(id, wanted.map((what) => ({ what, how: "a look", from: { user: true } })));
  conditions.drop(id, conditions.find(id, wanted[1]!).id);
  await open();
  await page.evaluate((id) => (location.hash = `#${id}`), id);
  await ask("Two");
  const about = card().getByRole("region", { name: "What was verified" });
  await about.getByText("Not everything is verified").waitFor();
  expect(await about.innerText()).toMatch(/Verified 1\/2/);
  const lines = (await about.getByRole("listitem").allInnerTexts()).map((text) => text.replace(/\s*\n\s*/g, ": "));
  expect(lines).toEqual([`${wanted[0]}: Nobody has verified this`, `${RIGHT}: 2 passed`]);
  await about.getByText(`You have dropped: ${wanted[1]}`).waitFor();
  // It is a quote, not the app's own text.
  await about.getByText("Not verified, in the words of the expert").waitFor();
  await about.getByText(left).waitFor();
  await card().getByText("What was verified also goes into the description of the pull request").click();
  const listed = card().getByRole("listitem").filter({ has: page.getByRole("checkbox") });
  await expect.poll(async () => (await listed.allInnerTexts()).map((text) => text.trim())).toEqual([`${RIGHT}: 2 passed`, wanted[0]]);
  expect(await listed.getByRole("checkbox").evaluateAll((all) => all.map((one) => (one as HTMLInputElement).checked))).toEqual([true, false]);
  expect(await card().locator(".choices").getByRole("button").allTextContents()).toEqual(["Allow without evidence", "Deny", "Say why not"]);
  await card().getByText("You are asked about a change that isn't verified each time").waitFor();
  await button("Allow without evidence").click();
  await page.locator(".message.assistant").last().getByText("Done").waitFor();
  expect(await forge.read(forge.pullRequests[0]!.head, "price.txt")).toBe("2\n");
});
