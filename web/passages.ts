import type { ExtraProps } from "react-markdown";

type Element = NonNullable<ExtraProps["node"]>;
type Root = { children: (Element["children"][number] | { type: "doctype" })[] };

/** Where a paragraph, a heading, a list, a table or code stands in a text */
export type Passage = { start: number; end: number };

/** The element around a passage. Markdown never makes one of these */
export const PASSAGE = "article";

/** For rehype. Puts an element around every passage. Footnotes stand elsewhere in the text, so they have none. */
export function separatePassages() {
  return (root: Root) => {
    root.children = root.children.map((node) => {
      if (node.type !== "element" || !node.position) return node;
      const { position } = node;
      return { type: "element", tagName: PASSAGE, properties: {}, children: [node], position };
    });
  };
}

/** The text with something else in place of a passage. Without anything, the empty lines after it go as well. */
export function replacePassage(text: string, { start, end }: Passage, content: string): string {
  const rest = text.slice(end);
  return text.slice(0, start) + (content.trim() ? content + rest : rest.replace(/^\s*\n/, ""));
}
