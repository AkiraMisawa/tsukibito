import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import { readDifference } from "../server/difference.ts";
import { git } from "../server/git.ts";
import { card, page } from "./browser.ts";
import { copy, lines, openCopy, show } from "./changed-copy.ts";
import { FIRST, post, restartWith } from "./harness.ts";
import { propose, verifyChange } from "./published.ts";

const file = (name: string) => card().locator(".changed-files details").filter({ has: page.locator(`b:text-is("${name}")`) });
/** The lines of a file that are new or gone, with their numbers */
const changed = (name: string) =>
  file(name)
    .locator("[data-line]")
    .evaluateAll((lines) =>
      lines.flatMap((line) => {
        const { line: number, lineType } = (line as HTMLElement).dataset;
        return lineType!.startsWith("change") ? `${number}${lineType === "change-addition" ? "+" : "-"} ${line.textContent!.trimEnd()}` : [];
      }),
    );

/** Has the expert ask whether what is in its copy may go out. */
async function askToPublish(id: string, isVerified = true): Promise<void> {
  const change = { title: "Round prices", description: "As asked", branch: "round" };
  await restartWith({ words: ["Published"], calls: [propose(change)] });
  if (isVerified) await verifyChange(id);
  await post(`/api/chats/${id}/messages`, { text: "Publish it", model: FIRST });
  await show(id);
  await card().getByText("May I open a pull request").waitFor();
}

test("the card about a change shows it like the pane", { tags: ["DEV-38"] }, async () => {
  const id = await openCopy({ "src/price.py": lines(40, { 23: "" }), "old.sql": "-- old\nselect 1;\n" });
  writeFileSync(copy("src", "price.py"), lines(40, { 20: "return 20", 23: "" }));
  writeFileSync(copy("new.txt"), "new\n");
  rmSync(copy("old.sql"));
  await askToPublish(id);
  // On a slow computer, the files are drawn in any order.
  await expect.poll(() => changed("price.py")).toEqual(["20- line 20", "20+ return 20"]);
  await expect.poll(() => changed("new.txt")).toEqual(["1+ new"]);
  // The A beside its name says it already.
  expect(await file("new.txt").textContent()).not.toContain("file mode");
  // A comment in SQL looks like the head of a patch once its line is gone.
  await expect.poll(() => changed("old.sql")).toEqual(["1- -- old", "2- select 1;"]);
  const summaries = await card().locator(".changed-files summary").allInnerTexts();
  expect(summaries.map((text) => text.replace(/\s+/g, " ").trim())).toEqual(["A new.txt +1 −0 Seen", "D old.sql +0 −2 Seen", "M price.py src +1 −1 Seen"]);
  const price = file("price.py");
  const word = price.locator("[data-line] span", { hasText: /^return$/ }).last();
  const colour = (text: typeof word) => text.evaluate((text) => getComputedStyle(text).color);
  await expect.poll(() => colour(word)).not.toBe(await colour(price.getByText("line 19", { exact: true })));

  // The lines around it come on request.
  expect(await price.getByText("line 2", { exact: true }).count()).toBe(0);
  await price.getByText("16 unchanged lines").first().waitFor();
  await price.locator("[data-expand-button]").first().click();
  await price.getByText("line 2", { exact: true }).waitFor();
  await price.getByText("17 unchanged lines").first().waitFor();
  expect(await changed("price.py")).toEqual(["20- line 20", "20+ return 20"]);
});

test.skipIf(process.platform === "win32")("the card shows what Git says besides the lines", { tags: ["DEV-38"] }, async () => {
  const id = await openCopy({ "run.sh": "one\ntwo\n", "stop.sh": "stop\n", "data.csv": "1\n" });
  writeFileSync(copy("run.sh"), "one\n2\n");
  chmodSync(copy("run.sh"), 0o755);
  chmodSync(copy("stop.sh"), 0o755);
  rmSync(copy("data.csv"));
  symlinkSync("run.sh", copy("data.csv"));
  await askToPublish(id);
  await expect.poll(() => changed("run.sh")).toEqual(["2- two", "2+ 2"]);
  await file("run.sh").getByText("new mode 100755").waitFor();
  await file("stop.sh").getByText("new mode 100755").waitFor();
  // The library would leave out that it becomes a link.
  const link = await file("data.csv").locator(".lines").textContent();
  expect(link).toContain("-1\nnew file mode 120000\n");
  expect(link).toContain("+run.sh\n");
});

test("every file has its own difference, whatever the ones before are", { tags: ["DEV-7", "SAFE-14"] }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "trees-"));
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  const run = async (args: string[], input?: string) => (await git(args, { directory, input })).stdout.toString().trim();
  await run(["init", "--quiet", "--bare"]);
  await run(["config", "diff.suppressBlankEmpty", "true"]);
  const tree = async (files: Record<string, [mode: string, text: string]>) => {
    const entries = Object.entries(files).map(async ([name, [mode, text]]) => `${mode} blob ${await run(["hash-object", "-w", "--stdin"], text)}\t${name}\n`);
    return run(["mktree"], (await Promise.all(entries)).join(""));
  };
  const TEXT = "100644";
  const from = await tree({ a: [TEXT, "a\n"], b: [TEXT, "one\rdiff --git a/x b/x\nx\n"], c: [TEXT, "c\n\n"] });
  const to = await tree({ a: ["120000", "c"], b: [TEXT, "two\rdiff --git a/x b/x\nx\n"], c: [TEXT, "C\n\n"], d: [TEXT, "d\n"] });
  const files = await readDifference((args) => git(args, { directory }), from, to);
  expect(files.map(({ path, state, content }) => [path, state, content])).toEqual([
    ["a", "changed", "deleted file mode 100644\n@@ -1 +0,0 @@\n-a\nnew file mode 120000\n@@ -0,0 +1 @@\n+c\n\\ No newline at end of file"],
    ["b", "changed", "@@ -1,2 +1,2 @@\n-one\rdiff --git a/x b/x\n+two\rdiff --git a/x b/x\n x"],
    // The last line is empty, and belongs to the difference.
    ["c", "changed", "@@ -1,2 +1,2 @@\n-c\n+C\n "],
    ["d", "added", "new file mode 100644\n@@ -0,0 +1 @@\n+d"],
  ]);
});

test("the card says so if nobody has named what has to hold", { tags: ["DEV-27"] }, async () => {
  const id = await openCopy({ "price.py": "1\n" });
  writeFileSync(copy("price.py"), "2\n");
  await askToPublish(id, false);
  const notice = card().getByRole("region", { name: "What was verified" }).locator(".notice");
  expect(await notice.innerText()).toMatch(/^Not verified\s+The expert hasn't named what has to hold for this change\.$/);
});
