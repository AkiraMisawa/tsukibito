import { expect, test } from "vitest";
import { open, page } from "./browser.ts";
import { addExpert, write } from "./folders.ts";
import { get, restartWith, watchUntil } from "./harness.ts";

const proposal = (name: string) => page.getByRole("region", { name });
const PRICER = "Look at the verification of pricer again";
const RATES = "Look at the verification of rates again";

test("the user has the verification of a repository looked at, or doesn't", { tags: ["DEV-35"] }, async () => {
  addExpert("dev", "Developer");
  const at = new Date().toISOString();
  const seen = ["pricer", "rates"].flatMap((name) =>
    ["a", "b", "c"].map((chat) => ({
      ...{ place: `forge.invalid/acme/${name}`, name, chat, expert: "dev", project: null, at },
      ...{ standing: "passed", seconds: 720, unsteady: ["npm test"], parts: ["api/go.mod"], missed: true },
    })),
  );
  write("checkups.json", JSON.stringify({ seen, answers: {} }));
  await restartWith({ words: ["I'll look into it"] });
  await open();
  await page.getByText("2 things need your decision.").waitFor();
  await proposal(RATES).getByRole("button", { name: "Never for this repository" }).click();
  await proposal(RATES).waitFor({ state: "detached" });

  // Whoever doesn't know what a verification is learns it, and what the reasons mean.
  await proposal(PRICER).getByText(/^Before an expert is done with a change, it has to verify that the change is right/).waitFor();
  const reasons = await proposal(PRICER).getByRole("listitem").allTextContents();
  expect(reasons[0]).toBe("In 3 requests, checks on GitHub failed although the change had been verified hereSo the verification misses some mistakes.");
  expect(reasons).toHaveLength(4);
  await proposal(PRICER).getByText(/^How changes to pricer are verified/).waitFor();
  const text = (await proposal(PRICER).locator("pre").textContent())!;
  for (const reason of [
    "- In 3 requests, checks on GitHub failed although the change had been verified here",
    "- With the same files, it once went well and once failed: npm test",
    "- New in the repository: api/go.mod",
    "- Verifying one change takes about 12 minutes",
  ]) {
    expect(text).toContain(reason);
  }
  await proposal(PRICER).getByRole("button", { name: "Ask for it" }).click();
  await proposal(PRICER).waitFor({ state: "detached" });

  // The expert has it as a request, with the text that the user has seen.
  const link = page.getByRole("main").getByRole("link", { name: PRICER });
  const id = new URL((await link.getAttribute("href"))!, page.url()).hash.slice(1);
  await link.click();
  await page.waitForURL(`**/#${id}`);
  await page.getByText("I'll look into it").first().waitFor();
  const { messages } = await watchUntil(id, ({ running }) => !running);
  expect(messages[0]).toMatchObject({ role: "user", text });
  expect(await get("/api/checkups")).toEqual([]);
});
