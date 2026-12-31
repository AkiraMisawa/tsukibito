import { expect, test } from "vitest";
import { ja } from "../shared/locales/ja.ts";
import { card, message, open, page, reply, send, tab } from "./browser.ts";
import { ANSWERS, startFakeForge, type FakeForge } from "./fake-forge.ts";
import { addExpert, write } from "./folders.ts";
import { host, restartWith } from "./harness.ts";

// The page of the review agent.

const CHANGES = { "price.txt": "one\n2\nthree\nfour\n", "AGENTS.md": null };
const READ = { name: "read_pull_request", args: {} };
const DRAFTS = {
  name: "draft_review",
  args: {
    ...ANSWERS,
    summary: "Two questions.",
    comments: [
      { file: "price.txt", line: 2, text: "Why a **digit**?" },
      { file: "price.txt", line: 4, first_line: 3, text: "Is four right?" },
    ],
  },
};

const main = () => page.getByRole("main");
const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
const comment = (line: number) => main().getByRole("group", { name: `Comment on line ${line}` });
const editor = (name: string) => main().getByRole("textbox", { name });
const pane = () => page.getByRole("complementary", { name: "Conversation" });
const decision = () => page.getByRole("combobox", { name: "Decision" });

async function openReviews(): Promise<void> {
  await open();
  await tab("Reviews").click();
  await main().getByText("No reviews yet").waitFor();
}

/** Has the review agent look at a pull request, on the page. */
async function review(address: string): Promise<void> {
  await restartWith({ words: ["Two ", "questions"], calls: [READ, DRAFTS] });
  await openReviews();
  await send(address);
  await comment(2).waitFor();
  await pane().getByText("Two questions").waitFor();
}

const propose = async (forge: FakeForge) =>
  (await forge.propose("Use digits", "Shorter", CHANGES)).html_url;

test("the user checks the drafts beside the difference and sends them", { tags: ["REVIEW-1", "REVIEW-2", "REVIEW-3", "REVIEW-5"] }, async () => {
  const forge = await startFakeForge();
  const address = await propose(forge);
  await review(address);
  expect(await main().getByRole("link", { name: "pricer #1" }).getAttribute("href")).toBe(address);
  await main().getByText("by ann").waitFor();
  await main().getByText("Two questions.").waitFor();
  await comment(4).getByText("Draft · Lines 3 to 4").waitFor();

  await comment(2).getByRole("button", { name: "Edit" }).click();
  expect(await editor("Comment on line 2").inputValue()).toBe("Why a **digit**?");
  await editor("Comment on line 2").fill("Why digits?");
  await button("Save").click();
  await comment(2).getByText("Why digits?").waitFor();
  await comment(4).getByRole("button", { name: "Delete" }).click();
  await button("Send 1 comment to GitHub").waitFor();

  // One of the user's own, on a line of a file that goes away
  const removed = page.locator("details").filter({ hasText: "AGENTS.md" });
  await removed.getByRole("button", { name: "Comment on line 1" }).click();
  await button("Cancel").click();
  expect(await editor("Comment on line 1").count()).toBe(0);
  await removed.getByRole("button", { name: "Comment on line 1" }).click();
  expect(await button("Save").isDisabled()).toBe(true);
  await editor("Comment on line 1").fill("Keep this file");
  await button("Save").click();
  await comment(1).getByText("Keep this file").waitFor();

  // GitHub takes no request for changes without words.
  await decision().selectOption("Request changes");
  await button("Edit the summary").click();
  await editor("Summary").fill("");
  await button("Save").click();
  await page.getByText("GitHub needs a summary for this.").waitFor();
  expect(await button("Send 2 comments to GitHub").isDisabled()).toBe(true);
  await button("Write a summary").click();
  await editor("Summary").fill("Please keep the words.");
  await button("Save").click();
  await button("Send 2 comments to GitHub").click();

  await page.getByText("You have requested changes on GitHub.").waitFor();
  expect(await page.getByRole("link", { name: "See the review" }).getAttribute("href")).toBe(
    `${address}#review-1`,
  );
  await comment(1).getByText("On GitHub").waitFor();
  expect(await comment(1).getByRole("button").count()).toBe(0);
  expect(forge.sentReviews).toMatchObject([
    {
      event: "REQUEST_CHANGES",
      body: "Please keep the words.",
      comments: [
        { path: "price.txt", line: 2, side: "RIGHT", body: "Why digits?" },
        { path: "AGENTS.md", line: 1, side: "LEFT", body: "Keep this file" },
      ],
    },
  ]);

  await tab("Reviews").click();
  const cells = () => main().getByRole("gridcell").allTextContents();
  await expect.poll(cells).toEqual([
    ...["Done", "Use digits", "pricer #1", "You have requested changes on GitHub."],
    expect.any(String),
  ]);
});

test("one line above each file says what happens to it", { tags: ["REVIEW-2"] }, async () => {
  const forge = await startFakeForge();
  await review(await propose(forge));
  const heads = main().locator(".changed-files summary");
  const texts = (await heads.allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
  expect(texts).toEqual(["D AGENTS.md +0 −1", "M price.txt +2 −1 2 comments"]);
  // The name isn't broken into pieces, and the numbers stand beside it.
  const areInOneLine = await heads.evaluateAll((heads) =>
    heads.map((head) => {
      const [name, end, ...more] = [...head.querySelectorAll("b, .line-end")].flatMap((part) => [...part.getClientRects()]);
      return more.length === 0 && end!.top < name!.bottom && name!.top < end!.bottom;
    }),
  );
  expect(areInOneLine).toEqual([true, true]);
});

test("the user talks with the review agent beside the difference", { tags: ["REVIEW-4", "REVIEW-5", "SCREEN-18", "SCREEN-21"] }, async () => {
  const forge = await startFakeForge();
  await review(`${await propose(forge)} Look at the digits`);
  await tab("Reviews").click();
  await main().getByText("2 comments are ready for you to check.").waitFor();
  // The conversation with tsukibito says so, too.
  await tab("Conversation").click();
  await main().getByRole("link", { name: "Use digits" }).click();
  await comment(4).waitFor();

  const less = { name: "draft_review", args: { comments: [{ file: "price.txt", line: 1, text: "Fine" }] } };
  await restartWith({ words: ["Added one"], calls: [less] });
  await send("Anything good?");
  await comment(1).getByText("Fine").waitFor();
  await reply().getByText("Added one").waitFor();
  await button("Send 3 comments to GitHub").waitFor();

  const width = async () => (await page.getByRole("complementary").boundingBox())!.width;
  const usual = await width();
  await page.getByRole("separator", { name: "Width of the side pane" }).press("ArrowLeft");
  await expect.poll(width).toBeCloseTo(usual + 14);

  // In a narrow window, the conversation comes over the difference.
  await page.setViewportSize({ width: 700, height: 700 });
  await message().waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Side pane" }).click();
  await message().waitFor();
  await page.keyboard.press("ControlOrMeta+.");
  await message().waitFor({ state: "hidden" });
});

test("the page says what stands in the way of a review", { tags: ["REVIEW-1", "REVIEW-2", "REVIEW-3"] }, async () => {
  const forge = await startFakeForge({ refuses: "The pull request is locked" });
  const address = await propose(forge);
  await openReviews();
  await send("Please review my code");
  await page.getByRole("alert").getByText("Give the address of a pull request").waitFor();
  expect(await message().inputValue()).toBe("Please review my code");

  await message().fill(address);
  await restartWith({ words: ["Two questions"], calls: [READ, DRAFTS] });
  await message().press("Enter");
  await button("Send 2 comments to GitHub").click();
  await page.getByRole("alert").getByText("The pull request is locked").waitFor();
  await comment(2).getByText("Draft").waitFor();

  // The author takes the file back while the user reads.
  await forge.propose("Use digits", "Shorter", { "AGENTS.md": null });
  await forge.git("update-ref", "refs/pull/1/head", "refs/pull/2/head");
  await restartWith({ words: ["Better"], calls: [READ] });
  await send("Look again");
  await main().getByText("These comments have no line any more").waitFor();
  await comment(4).getByText("Draft · price.txt:4 · Lines 3 to 4").waitFor();
});

test("on their own pull request, the user can only comment", { tags: ["REVIEW-3"] }, async () => {
  const forge = await startFakeForge();
  const address = await propose(forge);
  forge.pullRequests[0]!.user.login = "me";
  await review(address);
  await page.getByText("This pull request is yours, so GitHub takes only comments.").waitFor();
  expect(await decision().count()).toBe(0);
  await button("Send 2 comments to GitHub").click();
  await page.getByText("Your comments are on GitHub.").waitFor();
  expect(forge.sentReviews).toMatchObject([{ event: "COMMENT" }]);
});

test("the user has the agent begin with what waits, and lets it begin by itself", { tags: ["REVIEW-6", "REVIEW-7", "REVIEW-8"] }, async () => {
  const forge = await startFakeForge();
  await propose(forge);
  await forge.propose("Add a price", "", { "price.txt": "four\n" });
  forge.waiting.personally.push(1);
  addExpert("dev", "Developer", `repositories: [${forge.address}, https://a.invalid/acme/other.git]\n`);
  await restartWith({ words: ["Two ", "questions"], calls: [READ, DRAFTS] });
  await openReviews();
  const waiting = page.getByRole("region", { name: "Waiting for your review" });
  await waiting.getByText("pricer #1 by ann").waitFor();
  await waiting.getByText("Can't find out which reviews others ask you for: https://a.invalid").waitFor();
  await button("Have it reviewed").click();
  await button("Send 2 comments to GitHub").click();
  await page.getByText("Your comments are on GitHub.").waitFor();

  // The author asks again.
  forge.waiting.personally.push(1);
  await tab("Reviews").click();
  await button("Have it looked at again").click();
  await expect.poll(() => reply().count()).toBe(2);

  await tab("Reviews").click();
  const automatic = page.getByRole("switch", { name: "Begin by itself" });
  await waiting.getByText("500,000 tokens a day").waitFor();
  await automatic.click();
  await expect.poll(() => automatic.getAttribute("aria-checked")).toBe("true");
  const { reviewRequests } = await host.agent;
  await reviewRequests.check();
  forge.waiting.personally.push(2);
  await reviewRequests.check();
  await main().getByRole("link", { name: "Add a price" }).click();
  await pane().getByText("Automatic", { exact: true }).waitFor();
});

test("the page shows what holds, the architecture first", { tags: ["REVIEW-10", "REVIEW-12"] }, async () => {
  const forge = await startFakeForge();
  await review(await propose(forge));
  const findings = main().locator(".findings");
  expect(await findings.getByRole("heading").allTextContents()).toEqual([
    "Architecture",
    "Standards Change the standards",
  ]);
  await findings.getByText("The price stays in its own file.").waitFor();
  // What is broken is open, and the rest one click away.
  await findings.getByText("The price is not the job of this file.").waitFor();
  expect(await findings.getByText("Looked at price.txt.").first().isVisible()).toBe(false);
  await findings.getByText("9 kept").click();
  await findings.getByText("Looked at price.txt.").first().waitFor();
  await findings.getByText("2 not concerned").waitFor();
  await findings.getByText("AGENTS.md").waitFor();
  expect(await findings.getByText("not answered yet").count()).toBe(0);
});

test("the user says what must hold in which repository", { tags: ["REVIEW-11", "REVIEW-13"] }, async () => {
  addExpert("dev", "Developer", 'repositories: ["https://forge.invalid/acme/pricer.git"]\n');
  write("standards/broken.md", "---\nname: Broken\n---\n");
  await openReviews();
  await main().getByRole("link", { name: "Change the standards" }).click();
  const section = (name: string) => main().getByRole("region", { name, exact: true });
  await section("Architecture").getByText("Every repository · 6 lines").waitFor();
  await section("broken").getByText("There is no list with - in it").waitFor();
  await section("broken").getByRole("button", { name: "Delete" }).click();
  await button("Cancel").click();
  await section("broken").getByRole("button", { name: "Delete" }).click();
  await button("Delete my version").click();
  await section("broken").waitFor({ state: "detached" });

  // One that comes with the app, for a repository that an expert works with and for another one
  await section("Quant libraries").getByText("No repository yet · 8 lines").waitFor();
  await button('Edit "Quant libraries"').click();
  await main().getByRole("radio", { name: "Only these:" }).waitFor();
  await main().getByRole("checkbox", { name: "pricer" }).check();
  await editor("Other repositories, one address per line").fill("https://forge.invalid/acme/curves.git\n");
  await button("Save").click();
  await section("Quant libraries").getByText("pricer, https://forge.invalid/acme/curves.git · 8 lines").waitFor();
  await section("Quant libraries").getByText("Yours").waitFor();
  await button('Edit "Quant libraries"').click();
  await main().getByRole("checkbox", { name: "pricer" }).uncheck();
  await button("Save").click();
  await section("Quant libraries").getByText("https://forge.invalid/acme/curves.git · 8 lines", { exact: true }).waitFor();
  await button("Back to the original").click();
  await button("Delete my version").click();
  await section("Quant libraries").getByText("No repository yet · 8 lines").waitFor();

  await button("New standard").click();
  expect(await button("Save").isDisabled()).toBe(true);
  await button("Cancel").click();
  await button("New standard").click();
  await editor("Name").fill("Our prices");
  await editor("What must hold").fill("They have two digits.\n\nThey are positive.");
  await button("Save").click();
  await section("Our prices").getByText("Every repository · 2 lines").waitFor();
  await section("Our prices").getByText("They are positive.").waitFor();
});

test("standards of the app are in the language of the user", { tags: ["REVIEW-11"] }, async () => {
  const { architecture } = ja.standards.builtIn;
  await restartWith({ words: [] }, { language: "ja" });
  await open();
  await page.getByRole("link", { name: ja.tabs.reviews, exact: true }).click();
  await main().getByRole("link", { name: ja.review.changeStandards }).click();
  await main().getByRole("heading", { name: architecture.name }).waitFor();
  await main().getByText(architecture.items[0]!).waitFor();
  await main().getByRole("button", { name: ja.standards.edit, exact: false }).first().click();
  await main().getByRole("radio", { name: ja.standards.all }).check();
  await main().getByRole("button", { name: ja.standards.save }).click();
  await main().getByText(ja.standards.from.own).waitFor();
  const [own] = (await host.agent.then((agent) => agent.standards.list())).filter(({ source }) => source === "own");
  expect(own).toMatchObject({ name: architecture.name, items: architecture.items });
});

test("the user decides what the agent keeps for the next reviews", { tags: ["REVIEW-14", "REVIEW-15"] }, async () => {
  const forge = await startFakeForge();
  await review(await propose(forge));
  const keep = { name: "keep_standard", args: { item: "Prices have two digits.", linter: "ruff PLR2004" } };
  await restartWith({ words: ["Kept"], calls: [keep] });
  await send("Always look at the digits here");
  await card().getByText("May I have reviews check this from now on?").waitFor();
  await card().getByText("Prices have two digits.").waitFor();
  await card().getByText(forge.address).waitFor();
  await card().getByText("A linter can check this in the repository: ruff PLR2004.").waitFor();
  await card().getByRole("button", { name: "Allow" }).click();
  await reply().getByText("Kept").waitFor();
  const standards = (await host.agent).standards.list();
  expect(standards.at(-1)).toMatchObject({ name: "pricer", items: ["Prices have two digits."] });
});
