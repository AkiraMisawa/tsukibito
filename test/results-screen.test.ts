import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { message, open, page, paste, person, send } from "./browser.ts";
import type { Call } from "./fake-azure.ts";
import { addExpert, write } from "./folders.ts";
import { post, restartWith } from "./harness.ts";

const STOCK = "Instructions for stock";
const REPORT = `# Pears

There are 4 boxes left.

| Shelf | Boxes |
|---|---|
| West | 4 |

- Count them again:

      count --boxes 4
`;

const talk = () => page.getByRole("main");
/** What stands beside the conversation */
const pane = () => page.getByRole("complementary", { name: "Requests, tasks and files" });
const versions = () => pane().getByRole("combobox", { name: "Versions" });
const keep = (name: string, content: string, by = STOCK): Call => ({
  by,
  name: "save_to_project",
  args: { kind: "files", name, content, replace: true },
});

/** Opens a project whose expert saves something with the first request. */
async function begin(...saved: Call[]): Promise<string> {
  addExpert("stock", "Stock");
  const args = { expert: "stock", title: "Count", message: "Please count" };
  const ask = { by: "ask_expert", name: "ask_expert", args };
  const finish = { by: STOCK, name: "finish_request", args: { conclusion: "It is 4" } };
  await restartWith({ words: ["Four ", "boxes"], calls: [ask, ...saved, finish] });
  const response = await post("/api/projects", { name: "Move the stock" });
  await open();
  await person("Move the stock").click();
  // Until then, the message field is that of tsukibito.
  await page.getByRole("heading", { name: "Move the stock" }).waitFor();
  await send("How many are there?");
  await talk().getByText("is finished.").waitFor();
  return (await response.json()).id;
}

/** Everything that differs in the open file */
const changes = async () => ({
  old: await pane().locator("del").allTextContents(),
  new: await pane().locator("ins").allTextContents(),
});

test("a result opens from its card beside the conversation", { tags: ["PROJ-22"] }, async () => {
  await begin(
    keep("report.md", REPORT),
    keep("count.csv", "Shelf,Boxes\nWest,4\n"),
    keep("report.md", REPORT.replaceAll("4", "5")),
  );
  const cards = (place: ReturnType<typeof talk>) => place.locator(".file-card").allInnerTexts();
  const all = ["count.csv\nVersion 1", "Pears\nreport.md · Version 2"];
  await expect.poll(() => cards(talk())).toEqual(all);
  await pane().locator(".request > a", { hasText: "Count" }).click();
  await pane().getByText("Please count").waitFor();
  // The first report isn't worth a card of its own, because the same reply has replaced it.
  await expect.poll(() => cards(pane())).toEqual(all);

  await talk().getByRole("link", { name: "Pears" }).click();
  await pane().getByText("There are 5 boxes left.").waitFor();
  await message().fill("Not sent yet");
  await pane().getByRole("button", { name: "Use the whole width" }).click();
  await message().waitFor({ state: "hidden" });
  const widths = () => page.locator(".with-panel, .pane").evaluateAll((all) => all.map((e) => e.clientWidth));
  await expect.poll(async () => new Set(await widths()).size).toBe(1);
  await pane().getByRole("button", { name: "Show the conversation" }).click();
  await message().waitFor();
  expect(await message().inputValue()).toBe("Not sent yet");

  await talk().getByRole("link", { name: "count.csv" }).click();
  await pane().getByRole("gridcell", { name: "4" }).waitFor();
  await pane().getByRole("button", { name: "Delete" }).click();
  await pane().getByRole("button", { name: "Delete" }).click();
  await talk().getByText('"count.csv" is no longer here.').waitFor();
  await expect.poll(() => cards(talk())).toEqual([all[1]]);

  // Where the pane covers the conversation anyway, there is nothing to widen.
  await page.setViewportSize({ width: 360, height: 640 });
  await page.getByRole("button", { name: "Side pane" }).click();
  await talk().getByRole("link", { name: "Pears" }).click();
  await pane().getByText("There are 5 boxes left.").waitFor();
  expect(await pane().getByRole("button", { name: "Use the whole width" }).isVisible()).toBe(false);
  const beyond = (all: Element[]) => all.filter((e) => e.scrollWidth > e.clientWidth).length;
  expect(await page.locator(".half, .scroll").evaluateAll(beyond)).toBe(0);
});

test("the user compares versions, and brings one back", { tags: ["PROJ-23"] }, async () => {
  const again = "And with the new ones";
  const table = "Shelf,Boxes\nWest,4\nEast,7\n";
  const project = await begin(
    keep("report.md", REPORT),
    keep("count.csv", table),
    keep("report.md", REPORT.replaceAll("4", "12"), again),
    keep("count.csv", table.replace("4", "12"), again),
    keep("odd.txt", "Text", again),
  );
  write(`projects/${project}/files/odd.txt`, "\0");
  await pane().locator(".request > a", { hasText: "Count" }).click();
  await pane().getByRole("textbox", { name: "Message" }).fill(again);
  await pane().getByRole("button", { name: "Send" }).click();
  await pane().getByRole("link", { name: "report.md · Version 1 · now at version 2" }).waitFor();
  await pane().getByRole("link", { name: "report.md · Version 2" }).click();

  await pane().getByText("There are 12 boxes left.").waitFor();
  const labels = () => versions().getByRole("option").allTextContents();
  expect(await labels()).toEqual([
    expect.stringMatching(/^Version 2 · Stock, /),
    expect.stringMatching(/^Version 1 · Stock, /),
  ]);
  const compare = pane().getByRole("button", { name: "What changed" });
  await compare.click();
  await expect.poll(changes).toEqual({ old: ["4", "4", "4"], new: ["12", "12", "12"] });
  await versions().selectOption("1");
  await pane().getByText("There are 4 boxes left.").waitFor();
  await pane().getByText("This is version 1. The newest one is version 2.").waitFor();
  // Nothing was before it.
  expect(await compare.count()).toBe(0);
  const saved = page.waitForEvent("download");
  await pane().getByRole("link", { name: "Save a copy" }).click();
  expect(readFileSync(await (await saved).path(), "utf8")).toBe(REPORT);
  await pane().getByRole("button", { name: "Bring this version back" }).click();
  await expect.poll(() => versions().inputValue()).toBe("3");
  expect((await labels())[0]).toMatch(/^Version 3 · Version 1 again, /);
  await pane().getByText("There are 4 boxes left.").waitFor();
  await compare.click();
  await expect.poll(changes).toEqual({ old: ["12", "12", "12"], new: ["4", "4", "4"] });

  const look = async (name: string) => {
    await pane().getByRole("link", { name: "Back" }).click();
    await pane().getByRole("link", { name }).click();
    await compare.click();
  };
  await look("count.csv");
  await expect.poll(() => pane().locator(".minus, .plus").allTextContents()).toEqual(["-West,4\n", "+West,12\n"]);
  await look("odd.txt");
  await pane().getByText("The version before isn't text").waitFor();
  await compare.click();
  await pane().getByText("Text", { exact: true }).waitFor();
});

test("what is open is copied as it is shown", { tags: ["PROJ-29"] }, async () => {
  const report = `${REPORT}
| Date | Note |
|---|---|
| 1-2 | Fine |

- [x] Counted
- [ ] [Moved](plan.md)

See [the list](https://example.com/a?b&c).
`;
  const table = "Shelf,Boxes\nWest,4\nEast,1200\n";
  await begin(
    keep("report.md", report.replace("4 boxes", "7 boxes").replace("See", "Old.\n\nSee")),
    keep("report.md", report),
    keep("count.csv", table.replace("4", "7")),
    keep("count.csv", table),
  );
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const copy = async () => {
    // For a moment, it says that it has copied.
    await pane().getByRole("button", { name: /^(Copy as shown|Copied)$/ }).click();
    await pane().getByRole("button", { name: "Copied" }).waitFor();
    const { html, text } = await paste();
    const looks = [...html.matchAll(/<(\w+)[^>]* style=(?:"([^"]*)"|'([^']*)')[^>]*>([^<]*)/g)];
    const styleOf = (content: string) => {
      const [, , quoted, single] = looks.find(([, , , , inside]) => inside?.trim() === content) ?? [];
      return quoted ?? single;
    };
    return { text, styleOf, raw: html, html: html.replace(/ style=("[^"]*"|'[^']*')/g, "") };
  };
  const compare = () => pane().getByRole("button", { name: "What changed" }).click();

  await talk().getByRole("link", { name: "Pears" }).click();
  await pane().getByRole("gridcell", { name: "4" }).waitFor();
  const shown = await copy();
  expect(shown.text).toBe(report);
  for (const part of [
    "<h1>Pears</h1>",
    "<p>There are 4 boxes left.</p>",
    "<td>1-2</td><td>Fine</td>",
    "<li>\u2611 Counted</li>",
    "<pre><code>count --boxes 4</code></pre>",
    // The other file is only in the app.
    "<li>\u2610 Moved</li>",
    '<a href="https://example.com/a?b&#38;c">the list</a>',
  ]) {
    expect(shown.html).toContain(part);
  }
  // A mail doesn't know the styles of the app.
  expect(shown.styleOf("Pears")).toContain("font-weight:bold");
  for (const cell of ["West", "Fine"]) expect(shown.styleOf(cell)).toContain("border:1px solid");
  expect(shown.styleOf("4")).toContain("text-align:right");

  await compare();
  await pane().locator("del").first().waitFor();
  const compared = await copy();
  expect(compared.html).toContain("There are <del>7</del> <ins>4</ins> boxes left.");
  expect(compared.styleOf("7")).toContain("line-through");
  expect(compared.raw).toMatch(/line-through"><p [^>]*>Old\./);

  await pane().getByRole("link", { name: "Back" }).click();
  await pane().getByRole("link", { name: "count.csv" }).click();
  await pane().getByRole("gridcell", { name: "1200" }).waitFor();
  // As the user has sorted it
  await pane().getByRole("button", { name: "Column menu" }).last().click({ force: true });
  await page.getByRole("menuitem", { name: "Sort descending" }).click();
  expect((await copy()).text).toBe("Shelf\tBoxes\nEast\t1200\nWest\t4\n");
  await compare();
  await pane().locator(".minus").waitFor();
  const lines = await copy();
  expect(lines.styleOf("-West,7")).toBe(compared.styleOf("7"));
  expect(lines.styleOf("+West,4")).toBe(compared.styleOf("4"));
});
