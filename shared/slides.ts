// Slides are a text in Markdown: each heading begins one. The app decides where everything stands on them.
import type { Blockquote, Heading, Image, List, Nodes, Paragraph, PhrasingContent, RootContent, Table } from "mdast";
import { widthOf } from "./columns.ts";
import { readMarkdown } from "./markdown.ts";

export type SlideText = Paragraph | List;

/** What stands on a slide, as the text has it */
export type SlideBlock =
  | { kind: "text"; nodes: SlideText[] }
  | { kind: "table"; node: Table }
  /** What the app draws from another file of the project */
  | { kind: "figure"; node: Image };

export type SlideColumn = { heading: Heading; blocks: SlideBlock[] };

export type Slide = {
  /** The first heading of the first level makes the cover, and each later one begins a section */
  kind: "cover" | "section" | "content";
  title: Heading;
  /** Above the columns, if there are any */
  blocks: SlideBlock[];
  columns: SlideColumn[];
  /** What the speaker says. It never stands on the slide */
  notes: Blockquote[];
};

/** A line of the text that stands on no slide */
export type SlideProblem = { line: number; reason: "before-first" | "no-place" };

/** In points. As wide as a slide of PowerPoint */
export const SLIDE = { width: 960, height: 540 };
/** Of the headings, in points */
export const TITLE_SIZES = { cover: 34, section: 34, content: 26 };
/** How wide a heading gets, in points */
export const TITLE_WIDTH = 864;

export const isDeck = (file: string) => /\.slides$/i.test(file);

export function readSlides(text: string): { slides: Slide[]; problems: SlideProblem[] } {
  const slides: Slide[] = [];
  const problems: SlideProblem[] = [];

  for (const node of readMarkdown(text).content) {
    // Many tools have a line between two slides. Here, the headings are enough.
    if (node.type === "thematicBreak" || node.type === "definition") continue;
    if (node.type === "heading" && node.depth <= 2) {
      const kind = node.depth === 2 ? "content" : slides.length === 0 ? "cover" : "section";
      const children = breakTitle(keepLines(node).children, TITLE_SIZES[kind]);
      slides.push({ kind, title: { ...node, children }, blocks: [], columns: [], notes: [] });
      continue;
    }
    const slide = slides.at(-1);
    const isPlaced = slide && place(slide, keepLines(node));
    if (!isPlaced) problems.push({ line: node.position!.start.line, reason: slide ? "no-place" : "before-first" });
  }
  return { slides, problems };
}

/** Returns whether a slide of this kind has a place for it. */
function place(slide: Slide, node: RootContent): boolean {
  if (node.type === "blockquote") {
    slide.notes.push(node);
    return true;
  }
  const blocks = slide.columns.at(-1)?.blocks ?? slide.blocks;
  const figures = node.type === "paragraph" ? figuresOf(node) : [];
  if (figures.length === 0 && isText(node)) {
    const last = blocks.at(-1);
    if (last?.kind === "text") last.nodes.push(node);
    else blocks.push({ kind: "text", nodes: [node] });
    return true;
  }
  if (slide.kind !== "content") return false;
  if (node.type === "heading") slide.columns.push({ heading: node, blocks: [] });
  else if (node.type === "table") blocks.push({ kind: "table", node });
  else if (figures.length > 0) blocks.push(...figures.map((node) => ({ kind: "figure" as const, node })));
  else return false;
  return true;
}

export const isText = (node: Nodes): node is SlideText => node.type === "paragraph" || node.type === "list";

/** The pictures of a paragraph that holds nothing else */
function figuresOf({ children }: Paragraph): Image[] {
  const isEmpty = (node: PhrasingContent) => node.type === "break" || (node.type === "text" && !node.value.trim());
  const rest = children.filter((node) => !isEmpty(node));
  return rest.every((node) => node.type === "image") ? rest : [];
}

/** All blocks of a slide */
export const blocksOf = ({ blocks, columns }: Slide): SlideBlock[] => [...blocks, ...columns.flatMap(({ blocks }) => blocks)];

/** On a slide, a line ends where it does in the text. */
function keepLines<Node extends Nodes>(node: Node): Node {
  if (!("children" in node)) return node;
  const children = (node.children as Nodes[]).flatMap((child): Nodes[] => {
    if (child.type !== "text") return [keepLines(child)];
    const [first, ...others] = child.value.split(/[ \t]*\n[ \t]*/).map((value): Nodes => ({ type: "text", value }));
    return [first!, ...others.flatMap((line): Nodes[] => [{ type: "break" }, line])];
  });
  return { ...node, children };
}

/** The end of a phrase in Japanese: a comma, or the particles before the next word */
const PHRASE = /[\u3001\uFF0C]|\s|[\u3040-\u309F](?=[^\u3040-\u309F\u3001\u3002\u30FC])/gu;
const COMMA = /[\u3001\uFF0C]$/;

/** Breaks a heading that needs two lines between two phrases. PowerPoint would do so within a Japanese word. */
function breakTitle(nodes: PhrasingContent[], size: number): PhrasingContent[] {
  const [node, ...others] = nodes;
  if (node?.type !== "text" || others.length > 0) return nodes;
  const { value } = node;
  const lines = widthOf(value, size) / TITLE_WIDTH;
  if (lines <= 1 || lines > 2) return nodes;
  const parts = [...value.matchAll(PHRASE)].map(({ index }) => [value.slice(0, index + 1), value.slice(index + 1)] as const);
  // The shorter the longer one, the better. A comma may stand a little further away.
  const costOf = ([before, after]: readonly [string, string]) =>
    Math.max(widthOf(before, size), widthOf(after, size)) - (COMMA.test(before) ? 4 * size : 0);
  const best = parts.toSorted((a, b) => costOf(a) - costOf(b))[0];
  if (!best) return nodes;
  return [{ type: "text", value: best[0].trimEnd() }, { type: "break" }, { type: "text", value: best[1].trimStart() }];
}
