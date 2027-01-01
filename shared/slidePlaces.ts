// Where everything on a slide stands. The screen and PowerPoint get the same places, so nothing can be measured here.
import type { Heading, Image, PhrasingContent, Table } from "mdast";
import { columnWidths, widthOf } from "./columns.ts";
import { isDiagram } from "./diagram.ts";
import { blocksOf, isText, TITLE_SIZES, TITLE_WIDTH, type Slide, type SlideBlock, type SlideText } from "./slides.ts";

/** In points */
export type Box = { x: number; y: number; width: number; height: number };

/** Something in its place. `size` is that of its text */
export type Placed = Box & { size: number } & (
    | { kind: "heading"; node: Heading }
    | { kind: "text"; nodes: SlideText[] }
    | { kind: "table"; node: Table }
    | { kind: "figure"; node: Image }
  );

export type PlacedSlide = {
  title: Box & { size: number };
  placed: Placed[];
  /** Whether something is cut */
  isTooMuch: boolean;
};

/** Which tables from other files a slide shows, by their addresses */
export type Tables = ReadonlyMap<string, string[][]>;

const EDGE = 48;
export const BODY: Box = { x: EDGE, y: 104, width: TITLE_WIDTH, height: 386 };
export const TITLES: Record<Slide["kind"], Box> = {
  cover: { x: EDGE, y: 170, width: TITLE_WIDTH, height: 100 },
  section: { x: EDGE, y: 170, width: TITLE_WIDTH, height: 100 },
  content: { x: EDGE, y: 28, width: TITLE_WIDTH, height: 68 },
};
/** Below the title of the cover, or of a section */
export const SUBTITLE: Box = { x: EDGE, y: 286, width: TITLE_WIDTH, height: 130 };

/** Of the texts. The first one with which everything fits is taken */
export const SIZES = [18, 16, 14] as const;
/** The heights of a line and of the row of a table, and what is free between two paragraphs, for the size of the text */
export const LINE = 1.45;
export const ROW = 2;
export const PARAGRAPH = 0.45;
/** Where the text of a list begins, too */
export const INDENT = 1.15;
/** Between two blocks */
const GAP = 16;
/** Between two columns */
const COLUMN_GAP = 28;
/** The title of a figure, with what is free below it */
export const CAPTION = 22;
/** Of a chart or a diagram. Nobody could read a lower one */
const LOWEST_FIGURE = 130;
/** Beside the text of a cell, on each side */
export const CELL_EDGE = 10;
/** Of the width, for a text beside its chart */
const BESIDE = 0.34;

/** The size of the text in a table that stands in a text of this size */
const inTable = (size: number) => size - 2;

/** `room` is where everything but the title stands. The templates of PowerPoint have others than the app */
export function placeSlide(slide: Slide, tables: Tables, room: Box = slide.kind === "content" ? BODY : SUBTITLE): PlacedSlide {
  const title = { ...TITLES[slide.kind], size: TITLE_SIZES[slide.kind] };
  const hasLongTitle = linesOf(slide.title.children, title.size, title.width) > 2;
  if (slide.kind !== "content") {
    const layer = new Layer(SIZES[0]!, tables);
    layer.stack(slide.blocks, room);
    return { title, placed: layer.placed, isTooMuch: hasLongTitle || layer.isTooMuch };
  }
  let layer: Layer;
  for (const size of SIZES) {
    layer = new Layer(size, tables);
    layer.fill(slide, room);
    if (!layer.isTooMuch) break;
  }
  return { title, placed: layer!.placed, isTooMuch: hasLongTitle || layer!.isTooMuch };
}

/** One try, with texts of one size */
class Layer {
  readonly placed: Placed[] = [];
  isTooMuch = false;
  readonly #size: number;
  readonly #tables: Tables;

  constructor(size: number, tables: Tables) {
    this.#size = size;
    this.#tables = tables;
  }

  fill({ blocks, columns }: Slide, room: Box): void {
    if (columns.length === 0) return this.#arrange(blocks, room);
    beside(columns.length, this.#lead(blocks, room, 1.5 * GAP)).forEach((box, index) => {
      const { heading, blocks } = columns[index]!;
      const height = textHeight([{ type: "paragraph", children: heading.children }], this.#size, box.width);
      this.placed.push({ kind: "heading", node: heading, size: this.#size, ...box, height });
      this.stack(blocks, below(box, height + 6));
    });
  }

  /** Blocks without columns: figures stand beside each other, and a list beside its chart */
  #arrange(blocks: SlideBlock[], room: Box): void {
    const figures = blocks.filter((block) => block.kind === "figure");
    const others = blocks.filter((block) => block.kind !== "figure");
    if (figures.length > 1) {
      beside(figures.length, this.#lead(others, room, GAP)).forEach((box, index) => this.stack([figures[index]!], box));
      return;
    }
    const [first, second] = blocks;
    const text = others[0];
    const isPair = second && blocks.length === 2 && figures.length === 1 && text?.kind === "text";
    // A few words stand above their chart. A diagram needs the whole width, and a table brings its own height.
    const isBeside = isPair && this.#isChart(figures[0]!) && this.#heightOf([text], room.width) > 2 * LINE * this.#size;
    if (!isBeside) return this.stack(blocks, room);
    const narrow = room.width * BESIDE;
    const wide = room.width - narrow - COLUMN_GAP;
    const [left, right] = first === text ? [narrow, wide] : [wide, narrow];
    this.stack([first!], { ...room, width: left });
    this.stack([second], { ...room, x: room.x + left + COLUMN_GAP, width: right });
  }

  /** Puts blocks above everything else, and returns what is left of the room. */
  #lead(blocks: SlideBlock[], room: Box, gap: number): Box {
    if (blocks.length === 0) return room;
    const height = this.#heightOf(blocks, room.width);
    this.stack(blocks, { ...room, height });
    return below(room, height + gap);
  }

  /** One below the other. Figures share what the others leave over. */
  stack(blocks: SlideBlock[], box: Box): void {
    const heights = blocks.map((block) => this.#ownHeight(block, box.width));
    const figures = heights.filter((height) => height === null).length;
    const over = box.height - sum(heights.map((height) => height ?? 0)) - GAP * (blocks.length - 1);
    // Half a point is no more than rounding.
    if (over < figures * LOWEST_FIGURE - 0.5) this.isTooMuch = true;
    let { y } = box;
    blocks.forEach((block, index) => {
      const height = heights[index] ?? Math.max(over / figures, 0);
      const size = block.kind === "text" ? this.#size : inTable(this.#size);
      this.placed.push({ ...block, size, x: box.x, y, width: box.width, height });
      y += height + GAP;
    });
  }

  #isChart({ node }: SlideBlock & { kind: "figure" }): boolean {
    return !isDiagram(node.url) && !this.#tables.has(node.url);
  }

  /** What they need at least, one below the other */
  #heightOf(blocks: SlideBlock[], width: number): number {
    return sum(blocks.map((block) => this.#ownHeight(block, width) ?? LOWEST_FIGURE)) + GAP * (blocks.length - 1);
  }

  /** null for a figure that takes what the others leave over */
  #ownHeight(block: SlideBlock, width: number): number | null {
    if (block.kind === "text") return textHeight(block.nodes, this.#size, width);
    const size = inTable(this.#size);
    if (block.kind === "table") return tableHeight(cellsOf(block.node), size, width);
    const rows = this.#tables.get(block.node.url);
    return rows ? tableHeight(rows, size, width) + (block.node.alt ? CAPTION : 0) : null;
  }
}

const sum = (numbers: number[]) => numbers.reduce((sum, each) => sum + each, 0);
const below = (box: Box, by: number): Box => ({ ...box, y: box.y + by, height: box.height - by });

function beside(count: number, box: Box): Box[] {
  const width = (box.width - COLUMN_GAP * (count - 1)) / count;
  return Array.from({ length: count }, (_, index) => ({ ...box, x: box.x + index * (width + COLUMN_GAP), width }));
}

export function textHeight(nodes: SlideText[], size: number, width: number): number {
  const heights = nodes.flatMap((node) => {
    if (node.type === "paragraph") return [linesOf(node.children, size, width) * size * LINE];
    return node.children.map(({ children }) => textHeight(children.filter(isText), size, width - INDENT * size));
  });
  return sum(heights) + PARAGRAPH * size * Math.max(heights.length - 1, 0);
}

/** How high each row of a table gets */
export function rowHeights(rows: string[][], size: number, width: number): number[] {
  if (rows.length === 0) return [];
  const widths = columnWidths(rows, { size, width, edges: 2 * CELL_EDGE });
  return rows.map((row) => {
    const lines = row.map((text, column) => linesIn(text, size, (widths[column] ?? width) - 2 * CELL_EDGE));
    return size * (ROW + (Math.max(...lines, 1) - 1) * LINE);
  });
}

const tableHeight = (rows: string[][], size: number, width: number) => sum(rowHeights(rows, size, width));

/** The texts of a table in Markdown */
export const cellsOf = ({ children }: Table) => children.map((row) => row.children.map((cell) => wordsIn(cell.children)));

/** What a passage says, without how it looks */
export const wordsIn = (nodes: PhrasingContent[]): string =>
  nodes
    .map((node) => {
      if (node.type === "break") return "\n";
      if ("value" in node) return node.value;
      return "children" in node ? wordsIn(node.children) : node.type === "image" ? (node.alt ?? "") : "";
    })
    .join("");

export const linesOf = (nodes: PhrasingContent[], size: number, width: number) => linesIn(wordsIn(nodes), size, width);

/** Half a letter is no more than rounding: a column can be exactly as wide as its longest text. */
const linesIn = (text: string, size: number, width: number) =>
  sum(text.split("\n").map((line) => Math.max(1, Math.ceil((widthOf(line, size) - size / 2) / width))));

/** The figures of a slide that are drawn from the same address have to be read only once. */
export const addressesOn = (slides: Slide[]) => [
  ...new Set(slides.flatMap(blocksOf).flatMap((block) => (block.kind === "figure" ? [block.node.url] : []))),
];
