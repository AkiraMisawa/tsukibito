import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import { expect, test } from "vitest";
import { markdownPlugins } from "../shared/markdown.ts";
import { JAPANESE_BOLD } from "./multilingual.ts";

test("shows bold text next to Japanese punctuation", { tags: ["SCREEN-9"] }, () => {
  const markdown = createElement(Markdown, { remarkPlugins: markdownPlugins }, JAPANESE_BOLD);
  const [, bold, rest] = JAPANESE_BOLD.split("**");
  expect(renderToStaticMarkup(markdown)).toBe(`<p><strong>${bold}</strong>${rest}</p>`);
});
