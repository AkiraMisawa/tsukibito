import { expect, test } from "vitest";
import { message, open, page, reply, tab } from "./browser.ts";
import { startFakeForge, type FakeForge } from "./fake-forge.ts";
import { addExpert } from "./folders.ts";
import { host, restartWith } from "./harness.ts";

// The page of the review agent.

const CHANGES = { "price.txt": "one\n2\nthree\nfour\n", "AGENTS.md": null };
const READ = { name: "read_pull_request", args: {} };
const DRAFTS = {
  name: "draft_review",
  args: {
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
  await message().fill(address);
  await message().press("Enter");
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

test("the user talks with the review agent beside the difference", { tags: ["REVIEW-4", "REVIEW-5"] }, async () => {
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
  await message().fill("Anything good?");
  await message().press("Enter");
  await comment(1).getByText("Fine").waitFor();
  await reply().getByText("Added one").waitFor();
  await button("Send 3 comments to GitHub").waitFor();

  // In a narrow window, the conversation comes over the difference.
  await page.setViewportSize({ width: 700, height: 700 });
  expect(await message().isVisible()).toBe(false);
  await main().getByRole("button", { name: "Conversation" }).click();
  await message().waitFor();
  await pane().getByRole("button", { name: "Close" }).click();
  await message().waitFor({ state: "hidden" });
});

test("the page says what stands in the way of a review", { tags: ["REVIEW-1", "REVIEW-2", "REVIEW-3"] }, async () => {
  const forge = await startFakeForge({ refuses: "The pull request is locked" });
  const address = await propose(forge);
  await openReviews();
  await message().fill("Please review my code");
  await message().press("Enter");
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
  await message().fill("Look again");
  await message().press("Enter");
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
  await pane().getByText("Review agent · Automatic").waitFor();
});
