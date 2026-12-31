import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import { expect, test } from "vitest";
import { compareLines, compareMarkdown, showMarks } from "../web/difference.ts";
import { markdownPlugins } from "../shared/markdown.ts";
import { JAPANESE_CHANGE } from "./multilingual.ts";

/** What the screen shows, without line breaks. Parts that went or came stand in brackets */
function show(before: string, after: string): string {
  const parts = compareMarkdown(before, after).map(({ kind, text }) => {
    const options = { remarkPlugins: markdownPlugins, rehypePlugins: [showMarks] };
    const html = renderToStaticMarkup(createElement(Markdown, options, text)).replaceAll("\n", "");
    return kind === "same" ? html : `[${kind} ${html}]`;
  });
  return parts.join("");
}

const table = (...rows: string[]) => ["| Shelf | Boxes |", "| --- | --- |", ...rows].join("\n");
const row = (...cells: string[]) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;

test("changed words are marked where they stand", { tags: ["PROJ-23"] }, () => {
  expect(show("# Stock\n\nThere are 4 boxes left.", "# Stock\n\nThere are 12 boxes left.")).toBe(
    "<h1>Stock</h1><p>There are <del>4</del><ins>12</ins> boxes left.</p>",
  );
  const { before, after, shown } = JAPANESE_CHANGE;
  expect(show(before, after)).toBe(`<p>${shown}</p>`);
  // Words next to each other change together.
  expect(show("We still pass the old one", "We never sell the old one")).toBe(
    "<p>We <del>still pass</del><ins>never sell</ins> the old one</p>",
  );
  // The words around it keep their form.
  expect(show("All of the **red** pears are gone", "All of the **green** pears are gone")).toBe(
    "<p>All of the <strong><del>red</del><ins>green</ins></strong> pears are gone</p>",
  );
});

test("a table and a list stay in one piece", { tags: ["PROJ-23"] }, () => {
  const before = table("| West | 4 |", "| North | 5 |", "| East | 7 |");
  const after = table("| West | 6 |", "| East | 7 |", "| South \\| new | 8 |");
  const shown = show(before, after);
  expect(shown).toContain(row("West", "<del>4</del><ins>6</ins>"));
  expect(shown).toContain(row("<del> North </del>", "<del> 5 </del>"));
  expect(shown).toContain(row("East", "7"));
  expect(shown).toContain("South | new");
  expect(shown.match(/<table>/g)).toHaveLength(1);

  expect(show("1. Count\n2. Sell", "1. Count\n2. Pack\n3. Sell")).toBe(
    "<ol><li>Count</li><li><ins>Pack</ins></li><li>Sell</li></ol>",
  );
  expect(show("- Count\n- Pack\n- Sell", "- Sweep\n- Close\n- Sell")).toBe(
    "<ul><li><del>Count</del></li><li><del>Pack</del></li><li><ins>Sweep</ins></li><li><ins>Close</ins></li><li>Sell</li></ul>",
  );
});

test("what can't be put together stands below each other", { tags: ["PROJ-23"] }, () => {
  // Another column, another kind of text, code, and a paragraph that is new
  const wide = "| Shelf | Boxes | Bags |\n| --- | --- | --- |\n| West | 4 | 1 |";
  expect(show(table("| West | 4 |"), wide)).toMatch(/^\[old <table>.*<\/table>\]\[new <table>.*\]$/);
  expect(show("## Stock", "# Stock")).toBe("[old <h2>Stock</h2>][new <h1>Stock</h1>]");
  const code = (line: string) => `~~~\none\n\n${line}\n~~~`;
  expect(show(code("two"), code("three"))).toMatch(/^\[old <pre>.*two.*\]\[new <pre>.*three.*\]$/);
  expect(show("One", "One\n\n    kept\n\nTwo")).toContain("[new ");
  expect(show("One\n\nTwo", "One")).toBe("<p>One</p>[old <p>Two</p>]");
  expect(show("Nothing here is like it", "Quite another sentence")).toBe(
    "<p><del>Nothing here is like it</del><ins>Quite another sentence</ins></p>",
  );
});

test("a change that a mark could hide is shown whole", { tags: ["PROJ-23"] }, () => {
  expect(show("The boxes are red", "The boxes are *red*")).toBe(
    "<p><del>The boxes are red</del><ins>The boxes are </ins><em><ins>red</ins></em></p>",
  );
  // Code is a word of its own.
  expect(show("Call `sell` *twice* a day", "Call `pack()` *twice* a day")).toBe(
    "<p>Call <code><del>sell</del></code><code><ins>pack()</ins></code> <em>twice</em> a day</p>",
  );
  const link = (path: string) => `Read [the list](https://a.invalid/${path}) first`;
  const shown = show(link("one"), link("two"));
  expect(shown).toContain('<del>Read </del><a href="https://a.invalid/one"><del>the list</del></a>');
  expect(shown).toContain('<a href="https://a.invalid/two"><ins>the list</ins></a><ins> first</ins>');
  // An address without a name ends where the text does.
  expect(show("See https://a.invalid/one", "See https://a.invalid/two")).toContain(
    '<a href="https://a.invalid/two"><ins>https://a.invalid/two</ins></a>',
  );
});

test("other files are compared line by line", { tags: ["PROJ-23"] }, () => {
  const lines = (change = "") => ["a", "b", "c", "d", "e", `f${change}`, "g"].join("\n");
  expect(compareLines(lines(), lines("!"))).toBe(
    ["@@ -3 +3 @@", " c", " d", " e", "-f", "+f!", " g", "\\ No newline at end of file"].join("\n"),
  );
  // Nobody reads that much, and finding it could take minutes.
  const many = (word: string) => Array.from({ length: 5000 }, (_, i) => `${word} ${i}`).join("\n");
  expect(compareLines(many("west"), many("east"))).toBeNull();
  expect(show(many("west"), many("east")).slice(0, 44)).toBe("<p><del>west</del><ins>east</ins> 0<del>west");
});
