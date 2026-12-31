import type { FootnoteDefinition, Nodes, RootContent } from "mdast";
import remarkCjkFriendly from "remark-cjk-friendly";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

/** Without the second one, bold text next to Japanese punctuation shows its asterisks. */
export const markdownPlugins = [remarkGfm, remarkCjkFriendly];

const reader = unified().use(remarkParse).use(markdownPlugins).freeze();

export type Written = {
  content: RootContent[];
  /** The footnotes in the order of their numbers. The label of a reference is its number */
  notes: FootnoteDefinition[];
};

/** Reads a text to write it in another form. Links and pictures have their addresses, wherever these stand. */
export function readMarkdown(text: string): Written {
  const root = reader.runSync(reader.parse(text)) as Extract<Nodes, { type: "root" }>;
  const all = nodesIn(root);
  // If there are several of the same name, the first one counts.
  const find = <Type extends "definition" | "footnoteDefinition">(type: Type, name: string) =>
    all.find((node) => node.type === type && node.identifier === name) as Extract<Nodes, { type: Type }>;
  const notes = [...new Set(all.flatMap((node) => (node.type === "footnoteReference" ? node.identifier : [])))];
  for (const node of all) {
    if (node.type === "footnoteReference") node.label = String(notes.indexOf(node.identifier) + 1);
    if (node.type !== "linkReference" && node.type !== "imageReference") continue;
    const { url } = find("definition", node.identifier);
    Object.assign(node, { type: node.type === "linkReference" ? "link" : "image", url });
  }
  return { content: root.children, notes: notes.map((name) => find("footnoteDefinition", name)) };
}

const nodesIn = (node: Nodes): Nodes[] => [node, ...("children" in node ? node.children.flatMap(nodesIn) : [])];
