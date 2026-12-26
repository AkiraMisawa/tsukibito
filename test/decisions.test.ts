import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { acceptedDecisions, type Decision, decisionFiles, readDecision } from "./decisions.ts";
import { readSpecs } from "./specs.ts";

/** docs/adr/README.md explains these rules. */
const SECTIONS = ["Context", "Decision", "Cost", "Rejected", "Reopen when"];
const MAX_WORDS = 250;
const REJECTED_ITEM = /^- \*\*[^*]+\.\*\* \S/;

const ROOT = join(import.meta.dirname, "..");
const GUIDE = join(ROOT, "docs/adr/README.md");
const SPEC_ID = /^[A-Z]+-\d+$/;

const files = decisionFiles();

describe("decisions", { tags: ["repo"] }, () => {
  test.for(files)("%s has the form of a decision", (file) => {
    const { title, text } = readDecision(file);
    expect(file.slice("0000-".length), "The file is named after the title").toBe(`${slug(title)}.md`);

    const [, ...sections] = text.split(/^## /m);
    const contents = sections.map((section) => {
      const [name = "", ...lines] = section.split("\n");
      return { name, content: lines.join("\n").trim() };
    });
    expect(contents.map(({ name }) => name)).toEqual(SECTIONS);
    expect(contents.filter(({ content }) => !content), "Empty sections").toEqual([]);

    const rejected = contents.find(({ name }) => name === "Rejected")!.content;
    const items = rejected.split(/\n(?=\S)/);
    expect(items.filter((item) => !REJECTED_ITEM.test(item)), "Not like - **Option.** Reason").toEqual([]);

    const words = text.split(/\s+/).filter((word) => /\p{Letter}|\d/u.test(word));
    expect(words.length, "Words. Say less, or split the decision").toBeLessThanOrEqual(MAX_WORDS);
  });

  test.for(files)("%s points to what exists", (file) => {
    const { governs, replacedBy } = readDecision(file);
    const ids = new Set(readSpecs(() => true).map(({ id }) => id));
    const exists = (item: string) => (SPEC_ID.test(item) ? ids.has(item) : existsSync(join(ROOT, item)));
    expect(governs.filter((item) => !exists(item)), "Gone. Does the decision still hold?").toEqual([]);
    if (replacedBy) expect(files).toContain(replacedBy);
  });

  test("are numbered without gaps", () => {
    const numbers = files.map((file) => Number(file.slice(0, 4))).sort((a, b) => a - b);
    expect(numbers, "Give the newer one the next number").toEqual(numbers.map((_, index) => index + 1));
  });

  test("are listed in the guide", async () => {
    const [guide] = readFileSync(GUIDE, "utf8").replaceAll("\r\n", "\n").split("\n## In force\n");
    // `npm test -- decisions -u` writes the lists.
    await expect(`${guide}\n${lists(files.map(readDecision))}`).toMatchFileSnapshot(GUIDE);
  });

  // Continuous integration must have main. Elsewhere it may be missing.
  test("stay as they were accepted", ({ skip }) => {
    let accepted: Decision[] = [];
    try {
      accepted = acceptedDecisions();
    } catch (error) {
      if (process.env.CI) throw error;
      skip("This copy of the repository doesn't know origin/main");
    }
    const changed = accepted.filter(
      ({ file, text }) => !files.includes(file) || readDecision(file).text !== text,
    );
    expect(changed.map(({ file }) => file), "Write a new decision that replaces it").toEqual([]);
  });
});

function slug(title: string): string {
  return title.toLowerCase().replaceAll("'", "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function lists(decisions: Decision[]): string {
  const link = (file: string, title: string) => `[${title}](${file})`;
  const inForce = decisions
    .filter(({ replacedBy }) => !replacedBy)
    .map(({ file, title, governs }) => `| ${link(file, title)} | ${governs.join(", ")} |`);
  const replaced = decisions
    .filter(({ replacedBy }) => replacedBy)
    .map(({ file, title, replacedBy }) => `- ${link(file, title)}, by ${link(replacedBy!, replacedBy!)}`);
  return [
    "## In force\n",
    "| Decision | Governs |",
    "| --- | --- |",
    ...inForce,
    ...(replaced.length > 0 ? ["\n## Replaced\n", ...replaced] : []),
    "",
  ].join("\n");
}
