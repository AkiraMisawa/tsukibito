import { chmodSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { ChangedCopy, ChangedFile, Compared } from "../shared/chat.ts";
import type { ReviewView } from "../shared/reviews.ts";
import { showUnseen } from "../shared/unseen.ts";
import { card, page } from "./browser.ts";
import { copy, lines, openCopy, opener, pane, part, show } from "./changed-copy.ts";
import { ANSWERS, startFakeForge } from "./fake-forge.ts";
import { azure, FIRST, get, post, restartWith, settle, watchUntil } from "./harness.ts";
import { propose } from "./published.ts";

/** Reverses what follows, so that a reader sees another order than the computer. */
const REVERSED = "\u202E";
/** Begins like the lines in which Git tells about a file. Windows allows no such name. */
const ODD = process.platform === "win32" ? "-odd.txt" : ":odd.txt";

const seen = async (id: string, isSo: (files: ChangedFile[]) => boolean): Promise<ChangedFile[]> => {
  const filesOf = (changes: ChangedCopy[] | null) => changes?.[0]?.files ?? [];
  return filesOf((await watchUntil(id, ({ changes }) => isSo(filesOf(changes)))).changes);
};
const hunksOf = async (id: string, { texts }: ChangedFile, more = "") =>
  (await get<Compared>(`/api/chats/${id}/changes/pricer?before=${texts!.before}&after=${texts!.after}${more}`)).hunks;

test("a file that has moved is one file", { tags: ["DEV-50"] }, async () => {
  const id = await openCopy({ "src/price.py": lines(20), "same.txt": lines(9), [ODD]: lines(5), "empty.txt": "" });
  await restartWith({ words: [] });
  mkdirSync(copy("lib"));
  renameSync(copy("src", "price.py"), copy("lib", "prices.py"));
  writeFileSync(copy("lib", "prices.py"), lines(20, { 3: "third" }));
  renameSync(copy("same.txt"), copy("lib", "same.txt"));
  // It could be any other empty file.
  renameSync(copy("empty.txt"), copy("lib", "empty.txt"));
  writeFileSync(copy(ODD), lines(6));
  const files = await seen(id, (files) => files.length === 5);
  expect(files.map(({ path, from, state, added, removed, count }) => [path, from, state, added, removed, count])).toEqual([
    [ODD, undefined, "changed", 1, 0, 1],
    ["empty.txt", undefined, "deleted", 0, 0, 0],
    ["lib/empty.txt", undefined, "added", 0, 0, 0],
    ["lib/prices.py", "src/price.py", "changed", 1, 1, 1],
    ["lib/same.txt", "same.txt", "changed", 0, 0, 0],
  ]);
  expect(await hunksOf(id, files[4]!)).toBe("");
});

test("lines that differ only in spaces can be left out", { tags: ["DEV-51"] }, async () => {
  const before = "def price():\n    one\n    two\n    three\n";
  const id = await openCopy({ "both.py": before, "ends.txt": "1\n2\n", "other.txt": "a\n", "spaces.py": before });
  await restartWith({ words: [] });
  writeFileSync(copy("both.py"), "def price():\n  one\n  2\n  three\n");
  writeFileSync(copy("ends.txt"), "1\r\n2\r\n");
  writeFileSync(copy("other.txt"), "b\n");
  writeFileSync(copy("spaces.py"), "def price():\n\tone\n\ttwo\n    three\n");
  const files = await seen(id, (files) => files.length === 4);
  expect(files.map(({ path, added, removed, count, withoutSpaces }) => [path, { added, removed, count }, withoutSpaces])).toEqual([
    ["both.py", { added: 3, removed: 3, count: 1 }, { added: 1, removed: 1, count: 1 }],
    ["ends.txt", { added: 2, removed: 2, count: 1 }, { added: 0, removed: 0, count: 0 }],
    ["other.txt", { added: 1, removed: 1, count: 1 }, undefined],
    ["spaces.py", { added: 2, removed: 2, count: 1 }, { added: 0, removed: 0, count: 0 }],
  ]);
  const hunk = (await hunksOf(id, files[0]!, "&withoutSpaces="))!;
  expect(hunk.split("\n").slice(1)).toEqual([" ", " ", "-", "+", " ", ""]);
  expect(await hunksOf(id, files[3]!, "&withoutSpaces=")).toBe("");
});

test("nobody sees some characters, unless they belong to an emoji or a script", { tags: ["DEV-52"] }, () => {
  const belong = [
    "\u{1F468}\u200D\u{1F469}\u200D\u{1F467} \u2764\uFE0F\u200D\u{1F525} 1\uFE0F\u20E3",
    "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}",
    "\u0645\u06CC\u200C\u062E \u845B\u{E0100}",
    "a\tb\r\n",
  ];
  for (const text of belong) expect(showUnseen(text)).toBe(text);
  const shown = {
    "is\u200BAdmin": "is⟨U+200B⟩Admin",
    [`x ${REVERSED}y`]: "x ⟨U+202E⟩y",
    "a\u200Db\uFE0F": "a⟨U+200D⟩b⟨U+FE0F⟩",
    // Text can hide in these behind an emoji.
    "\u{1F600}\uFE01\uFE02\u{E0041}": "\u{1F600}\uFE01⟨U+FE02⟩⟨U+E0041⟩",
    "\u001B[0m\u0000": "⟨U+001B⟩[0m⟨U+0000⟩",
  };
  for (const [text, now] of Object.entries(shown)) expect(showUnseen(text)).toBe(now);
});

test("the pane shows what matters in a change", { tags: ["DEV-31", "DEV-50", "DEV-51", "DEV-52"] }, async () => {
  const id = await openCopy({
    "src/price.py": lines(20),
    "src/same.py": lines(9),
    "src/spaces.py": "if a:\n    b\n",
    "src/user.py": "known = 'a\u200Bb'\nadmin = no\n",
  });
  await restartWith({ words: [] });
  renameSync(copy("src", "price.py"), copy("src", "prices.py"));
  writeFileSync(copy("src", "prices.py"), lines(20, { 3: "third" }));
  mkdirSync(copy("lib"));
  renameSync(copy("src", "same.py"), copy("lib", "same.py"));
  writeFileSync(copy("src", "spaces.py"), "if a:\n  b\n");
  writeFileSync(copy("src", "user.py"), `known = 'a\u200Bb'\nadmin = ${REVERSED}no\n`);
  await seen(id, (files) => files.length === 4);
  await show(id);
  await opener().click();
  const summary = async (name: string) => (await part(name).locator("summary").innerText()).replace(/\s+/g, " ").trim();
  await part("prices.py").getByText("third").waitFor();
  expect(await summary("prices.py")).toBe("R prices.py ← price.py src +1 −1 Seen");
  expect(await summary("same.py")).toBe("R same.py ← src/same.py lib +0 −0 Seen");
  await part("same.py").getByText("What the file says is the same.").waitFor();
  await part("user.py").getByText("⟨U+202E⟩no").waitFor();
  // The other one was there before.
  await part("user.py").getByText(/^Characters that nobody sees .+: U\+202E$/).waitFor();

  const spaces = part("spaces.py");
  const drawn = () => spaces.locator("[data-line]").count();
  await spaces.getByText("Only spaces, tabs or line ends are different.").waitFor();
  await expect.poll(drawn).toBeGreaterThan(0);
  const counts = pane().locator("header .line-counts");
  expect(await counts.innerText()).toBe("+3 −3");
  const ignore = pane().getByRole("button", { name: "Ignore spaces" });
  await ignore.click();
  await expect.poll(drawn).toBe(0);
  expect(await counts.innerText()).toBe("+2 −2");
  await expect.poll(() => pane().locator(".change-number").innerText()).toContain("of 2");
  await ignore.click();
  await expect.poll(drawn).toBeGreaterThan(0);
  await expect.poll(() => pane().locator(".change-number").innerText()).toContain("of 3");

  const openFiles = () => pane().locator(".differences details[open]").count();
  expect(await openFiles()).toBe(4);
  await spaces.locator("summary").click();
  await expect.poll(openFiles).toBe(3);
  await pane().getByRole("button", { name: "Close all" }).click();
  await expect.poll(openFiles).toBe(0);
  await pane().getByRole("button", { name: "Open all" }).click();
  await expect.poll(openFiles).toBe(4);
});

test.skipIf(process.platform === "win32")("a file with other rights only says that its text is the same", { tags: ["DEV-31"] }, async () => {
  const id = await openCopy({ "run.sh": "one\n" });
  await restartWith({ words: [] });
  chmodSync(copy("run.sh"), 0o755);
  await seen(id, (files) => files.length === 1);
  await show(id);
  await opener().click();
  await part("run.sh").getByText("What the file says is the same.").waitFor();
});

test("the card about a change shows what has moved, and what nobody would see", { tags: ["DEV-50", "DEV-52", "DEV-26"] }, async () => {
  const id = await openCopy({ "price.py": lines(20), "same.py": lines(9) });
  renameSync(copy("price.py"), copy("price.md"));
  writeFileSync(copy("price.md"), lines(20, { 3: `${REVERSED}third` }));
  renameSync(copy("same.py"), copy("same.md"));
  const change = propose({ title: "Write it down", description: "As asked", branch: "words" });
  await restartWith({ words: ["Published"], calls: [change, change] });
  await post(`/api/chats/${id}/messages`, { text: "Publish it", model: FIRST });
  await show(id);
  await card().getByText("May I open a pull request").waitFor();
  const file = (name: string) => card().locator(".changed-files details").filter({ has: page.locator(`b:text-is("${name}")`) });
  await file("price.md").getByText("⟨U+202E⟩third").waitFor();
  await file("price.md").getByText(/^Characters that nobody sees .+: U\+202E$/).waitFor();
  expect((await file("price.md").locator("summary").innerText()).replace(/\s+/g, " ").trim()).toBe("R price.md ← price.py +1 −1 Seen");
  await file("same.md").getByText("What the file says is the same.").waitFor();
  // Texts need no conditions, but what was code before does.
  await card().getByText("Not verified", { exact: true }).waitFor();
});

test("a review shows what has moved, and what nobody would see", { tags: ["DEV-50", "DEV-52", "REVIEW-2"] }, async () => {
  const forge = await startFakeForge({ files: { "price.py": lines(20), "same.py": lines(9) } });
  const { html_url } = await forge.propose("Move it", "To the others", {
    "price.py": null,
    "lib/price.py": lines(20, { 3: `${REVERSED}third` }),
    "same.py": null,
    "lib/same.py": lines(9),
  });
  const draft = (line: number) => {
    const comments = [{ file: "lib/price.py", line, text: "Why?" }];
    return { name: "draft_review", args: { summary: "Fine", comments, ...ANSWERS } };
  };
  // GitHub shows only what is different, and takes no comment on the rest.
  await restartWith({ words: ["Done"], calls: [{ name: "read_pull_request", args: {} }, draft(15), draft(3)] });
  const { id } = await (await post("/api/reviews", { text: html_url, model: FIRST })).json();
  await settle();
  const requests = azure.requests.map((request) => JSON.stringify(request));
  expect(requests.at(-1)).toContain("## lib/price.py (was price.py, +1 -1)");
  expect(requests.at(-1)).toContain("3+⟨U+202E⟩third");
  const { files, comments } = await get<ReviewView>(`/api/reviews/${id}`);
  expect(files!.map(({ path, from }) => [path, from])).toEqual([["lib/price.py", "price.py"], ["lib/same.py", "same.py"]]);
  expect(comments).toMatchObject([{ path: "lib/price.py", line: 3 }]);

  await show(id);
  const file = (name: string) => page.getByRole("main").locator("details").filter({ has: page.getByText(`← ${name}`) });
  await file("price.py").getByText("⟨U+202E⟩third").waitFor();
  await file("price.py").getByText(/^Characters that nobody sees .+: U\+202E$/).waitFor();
  await file("same.py").getByText("What the file says is the same.").waitFor();
});
