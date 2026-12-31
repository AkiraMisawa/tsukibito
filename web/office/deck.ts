// Writes slides as a file of PowerPoint. Everything stands where it does in the app, and others can go on with it there.
import type { ChartDefinition } from "@ex-grid/chart";
import type { Image } from "mdast";
import { columnWidths, widthOf } from "../../shared/columns.ts";
import { BODY, CAPTION, CELL_EDGE, LINE, linesOf, placeSlide, rowHeights, SIZES, textHeight, type Box, type Placed, type Tables } from "../../shared/slidePlaces.ts";
import { blocksOf, isText, type Slide } from "../../shared/slides.ts";
import { CHART_TEXT, commonRange, toSlideChart } from "../slideCharts.ts";
import { fitDiagram } from "../slideDiagrams.ts";
import { tablesOf, type SlideFigure, type SlideFigures } from "../slideFigures.ts";
import { toTable } from "../table.ts";
import { addChart, chartFrame, type ChartOptions } from "./chart.ts";
import { emu, faint, pale, Units } from "./drawing.ts";
import { escape, type OfficeFile } from "./file.ts";
import { plainText, runsOf, type Run } from "./runs.ts";
import { shapesOf, type Drawn } from "./shapes.ts";
import { COLOURED, holder, NAMES, NO_EDGES, PLACES, treeOf, TYPE, type DeckFrame, type SlideLayout, type TextRoom } from "./slideParts.ts";
import { FREE_LIST, SlideTexts, type Look } from "./slideTexts.ts";

export type Shown = Exclude<SlideFigure, { kind: "none" }>;

type Options = {
  /** What the slides are written into */
  frame: DeckFrame;
  slides: Slide[];
  figures: SlideFigures;
  /** Says for the notes where the numbers of a slide are from */
  sourceOf: (figure: Shown) => string;
  /** Says on the slide why a figure isn't there */
  missing: (image: Image, reason: string) => string;
};

const TABLE = "http://schemas.openxmlformats.org/drawingml/2006/table";
/** The style of a table without lines and grounds, which every PowerPoint knows */
const BARE_TABLE = "{2D5ABB26-0587-4C30-8999-92F81FD0307C}";
/** The ids of slides begin here. */
const FIRST_ID = 256;
const NOTES_TEXT = 12;
const MISSING_TEXT = 14;
const CAPTION_TEXT = 12;
/** Of a chart in a part of a diagram */
const SMALL_TEXT = 9;
/** Of a title, for the size of its text. Templates set it closer than a text */
const TITLE_LINE = 1.2;
/** Of the usual size. A smaller title wouldn't look like one any more */
const SMALLEST = 0.6;
/** A little wider than others, because nobody knows the font in which a name is drawn at last */
const measure = (text: string, size: number) => widthOf(text, size) * 1.04;

export function writeDeck({ frame, slides, ...options }: Options): Uint8Array<ArrayBuffer> {
  const { file, main, layouts, finish } = frame;
  const { titleRoom } = layouts.content;
  // Titles have the same size on all slides, as small as the longest one needs it.
  const contents = slides.filter(({ kind }) => kind === "content");
  const titleSize = titleRoom && Math.min(titleRoom.size, ...contents.map((slide) => titleSizeOf(slide, titleRoom)));
  const list = slides.map((slide, index) => {
    const path = file.free("ppt/slides/slide#.xml");
    new SlideWriter(frame, path, slide, options).write(slide.kind === "content" ? titleSize : undefined);
    return `<p:sldId id="${FIRST_ID + index}" r:id="${file.relate(main, "slide", path)}"/>`;
  });
  finish(`<p:sldIdLst>${list.join("")}</p:sldIdLst>`);
  return file.save();
}

type Cell = { text: string; runs: Run[] };

class SlideWriter {
  readonly #frame: DeckFrame;
  readonly #file: OfficeFile;
  readonly #path: string;
  readonly #slide: Slide;
  readonly #options: Omit<Options, "frame" | "slides">;
  readonly #layout: SlideLayout;
  readonly #placed: Placed[];
  readonly #units: Units;
  readonly #texts: SlideTexts;
  /** For what is as large as the layout has it */
  readonly #layoutTexts: SlideTexts;
  #lastId = 1;

  constructor(frame: DeckFrame, path: string, slide: Slide, options: Omit<Options, "frame" | "slides">) {
    this.#frame = frame;
    this.#file = frame.file;
    this.#path = path;
    this.#slide = slide;
    this.#options = options;
    const { layouts } = frame;
    const [placed, shrunk] = placeIn(slide, tablesOf(options.figures), layouts[slide.kind].room);
    this.#placed = placed;
    this.#units = new Units(frame.zoom * shrunk);
    // The first text belongs into the layout, so that PowerPoint shows it in its outline.
    this.#layout = slide.kind === "content" && !placed.some(({ kind }) => kind === "text") ? layouts.titleOnly : layouts[slide.kind];
    this.#texts = new SlideTexts(this.#file, path, this.#units);
    this.#layoutTexts = new SlideTexts(this.#file, path, new Units(frame.zoom));
  }

  /** Without a size, its title is as large as the layout has it, or smaller if it needs that. */
  write(titleSize?: number): void {
    const { path, title, titleRoom, text, repeated, colours } = this.#layout;
    this.#file.relate(this.#path, "slideLayout", path);
    const look = titleRoom && smallerThan(titleRoom, titleSize ?? titleSizeOf(this.#slide, titleRoom));
    const first = text === null ? undefined : this.#placed.find((each) => each.kind === "text");
    const shapes = [
      holder(this.#nextId(), "Title", title, "", `<a:bodyPr/><a:lstStyle/>${this.#layoutTexts.line(runsOf(this.#slide.title.children), look)}`),
      ...this.#placed.map((each) => (each === first ? this.#mainText(each, text!) : this.#shape(each))),
      ...repeated.map(({ name, place, body }) => holder(this.#nextId(), name, place, "", body)),
    ];
    this.#file.add(this.#path, `${TYPE}.slide+xml`, `<p:sld ${NAMES}>${treeOf(shapes.join(""))}${colours}</p:sld>`);
    this.#addNotes();
  }

  #nextId = () => ++this.#lastId;

  #mainText({ nodes, size, ...box }: Placed & { kind: "text" }, place: string): string {
    const { textRoom, bullets } = this.#layout;
    const fit = "<a:normAutofit/>";
    if (this.#slide.kind === "content") {
      // In a template, a text is as large as the app has placed it, whatever the layout says.
      const text = this.#texts.paragraphs(nodes, size === SIZES[0] && !textRoom ? {} : { size, bullets });
      const body = `<a:bodyPr ${NO_EDGES} anchor="t">${fit}</a:bodyPr><a:lstStyle/>${text}`;
      return holder(this.#nextId(), "Text", place, this.#units.placeOf(box), body);
    }
    const look = textRoom && smallerThan(textRoom, shrink(textRoom, (size) => textHeight(nodes, size, textRoom.width)));
    const text = this.#layoutTexts.paragraphs(nodes, { ...look, bullets });
    return holder(this.#nextId(), "Subtitle", place, "", `<a:bodyPr>${fit}</a:bodyPr><a:lstStyle/>${text}`);
  }

  #shape(placed: Placed): string {
    switch (placed.kind) {
      case "text":
        return this.#textBox(placed, this.#texts.paragraphs(placed.nodes, { size: placed.size }));
      case "heading":
        return this.#textBox(placed, this.#texts.line(runsOf(placed.node.children), { size: placed.size, isBold: true }));
      case "table": {
        const rows = placed.node.children.map((row) =>
          row.children.map(({ children }): Cell => ({ text: plainText(children), runs: runsOf(children) })),
        );
        return this.#table("", placed, rows, placed.size);
      }
      case "figure":
        return this.#figure(placed);
    }
  }

  #figure({ node, size, ...box }: Placed & { kind: "figure" }): string {
    const { figures, missing } = this.#options;
    const figure = figures.get(node.url) ?? { kind: "none", reason: "" };
    if (figure.kind === "none") {
      return this.#textBox(box, this.#texts.line([{ text: missing(node, figure.reason) }], { size: MISSING_TEXT, fill: faint(65) }));
    }
    const title = node.alt ?? "";
    const above = title ? CAPTION : 0;
    const caption = title && this.#textBox({ ...box, height: above }, this.#texts.line([{ text: title }], { size: CAPTION_TEXT, isBold: true }));
    const room = { ...box, y: box.y + above, height: box.height - above };
    return caption + this.#content(figure, title, room, size);
  }

  #content(figure: Shown, title: string, room: Box, size: number): string {
    switch (figure.kind) {
      case "table":
        return this.#table(title, room, figure.rows.map((row) => row.map((text) => ({ text, runs: [{ text }] }))), size);
      case "chart": {
        const range = commonRange(this.#slide, this.#options.figures, figure.file);
        const options = { size: CHART_TEXT, range };
        return this.#graphic(title || "Chart", room, this.#chart(toSlideChart(figure.definition, room), options));
      }
      case "diagram": {
        const { look, layout, zoom } = fitDiagram(figure.diagram, figure.look, measure, room);
        const name = title || figure.diagram.title || "Diagram";
        const chartIn: Drawn["chartIn"] = ({ name, chart }, box, accent) => {
          const definition = figure.charts.get(chart!);
          return definition ? this.#graphic(name, box, this.#chart(definition, { size: SMALL_TEXT * zoom, isSmall: true, accent })) : "";
        };
        return shapesOf({ layout, look, title: name, zoom, chartIn, nextId: this.#nextId, units: this.#units }, room);
      }
    }
  }

  #chart(definition: ChartDefinition, options: ChartOptions): string {
    const path = addChart(this.#file, "ppt", definition, { ...options, size: options.size * this.#units.zoom });
    return chartFrame(this.#file.relate(this.#path, "chart", path));
  }

  /** What holds a table or a chart. The title is for whoever can't see it, too. */
  #graphic(title: string, box: Box, content: string): string {
    const about = `<p:cNvPr id="${this.#nextId()}" name="${escape(title)}" descr="${escape(title)}"/><p:cNvGraphicFramePr/><p:nvPr/>`;
    return `<p:graphicFrame><p:nvGraphicFramePr>${about}</p:nvGraphicFramePr>${this.#units.placeOf(box, "p:xfrm")}${content}</p:graphicFrame>`;
  }

  #table(title: string, box: Box, rows: Cell[][], size: number): string {
    const texts = rows.map((row) => row.map(({ text }) => text));
    const [head = [], ...others] = texts;
    if (head.length === 0) return "";
    const { emu, hundredths } = this.#units;
    const { columns } = toTable(head, others);
    const widths = columnWidths(texts, { size, width: box.width, edges: 2 * CELL_EDGE });
    const heights = rowHeights(texts, size, box.width);
    const written = rows.map((row, index) => {
      // Two cells share the line between them, and both have to say how it looks.
      const lines = edge("L") + edge("R") + edge("T", lineBelow(index - 1)) + edge("B", lineBelow(index));
      const cells = widths.map((_, column) => {
        const side = columns[column]!.number ? "r" : "l";
        const text = this.#texts.join(row[column]?.runs ?? [], { size, isBold: index === 0 });
        // An empty cell would be as high as a text of the usual size.
        const end = text ? "" : `<a:endParaRPr lang="en-US" sz="${hundredths(size)}"/>`;
        const margins = `marL="${emu(column === 0 ? 0 : CELL_EDGE)}" marR="${emu(CELL_EDGE)}" marT="${emu(2)}" marB="${emu(2)}"`;
        return `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="${side}"/>${text}${end}</a:p></a:txBody><a:tcPr ${margins} anchor="ctr">${lines}<a:noFill/></a:tcPr></a:tc>`;
      });
      return `<a:tr h="${emu(heights[index]!)}">${cells.join("")}</a:tr>`;
    });
    const grid = widths.map((width) => `<a:gridCol w="${emu(width)}"/>`).join("");
    const table = `<a:tbl><a:tblPr firstRow="1"><a:tableStyleId>${BARE_TABLE}</a:tableStyleId></a:tblPr><a:tblGrid>${grid}</a:tblGrid>${written.join("")}</a:tbl>`;
    const graphic = `<a:graphic><a:graphicData uri="${TABLE}">${table}</a:graphicData></a:graphic>`;
    return this.#graphic(title || "Table", { ...box, width: sum(widths), height: sum(heights) }, graphic);
  }

  #textBox(box: Box, paragraphs: string): string {
    const about = `<p:cNvPr id="${this.#nextId()}" name="Text"/><p:cNvSpPr txBox="1"/><p:nvPr/>`;
    const looks = `${this.#units.placeOf(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/>`;
    const body = `<a:bodyPr wrap="square" ${NO_EDGES}><a:noAutofit/></a:bodyPr>${FREE_LIST}${paragraphs}`;
    return `<p:sp><p:nvSpPr>${about}</p:nvSpPr><p:spPr>${looks}</p:spPr><p:txBody>${body}</p:txBody></p:sp>`;
  }

  /** What the speaker says, and then where the numbers of the slide are from */
  #addNotes(): void {
    const { figures, sourceOf } = this.#options;
    const shown = blocksOf(this.#slide).flatMap((block) => (block.kind === "figure" ? (figures.get(block.node.url) ?? []) : []));
    const sources = new Set(shown.flatMap((figure) => (figure.kind === "none" ? [] : [sourceOf(figure)])));
    const said = this.#slide.notes.flatMap(({ children }) => children.filter(isText));
    if (said.length + sources.size === 0) return;

    const path = this.#path.replace("slides/slide", "notesSlides/notesSlide");
    this.#file.relate(path, "notesMaster", this.#frame.notesMaster);
    this.#file.relate(path, "slide", this.#path);
    this.#file.relate(this.#path, "notesSlide", path);
    const below = [...sources].map((text) => this.#texts.line([{ text }]));
    const locks = `<a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/>`;
    const picture = holder(2, "Slide", PLACES.picture, "", "", locks);
    const text = `<a:bodyPr/><a:lstStyle/>${new SlideTexts(this.#file, path).paragraphs(said, { size: NOTES_TEXT })}${below.join("")}`;
    const tree = treeOf(picture + holder(3, "Notes", PLACES.notes, "", text));
    this.#file.add(path, `${TYPE}.notesSlide+xml`, `<p:notes ${NAMES}>${tree}${COLOURED}</p:notes>`);
  }
}

/**
 * Places what is on a slide in the room of its layout. That of a template can be smaller than in the app. If something
 * doesn't fit then, all of the slide gets as much smaller. The second value says how much
 */
function placeIn(slide: Slide, tables: Tables, room: Box): [placed: Placed[], shrunk: number] {
  const { placed, isTooMuch } = placeSlide(slide, tables, room);
  const share = Math.min(room.width / BODY.width, room.height / BODY.height);
  if (!isTooMuch || slide.kind !== "content" || share >= 1) return [placed, 1];
  const larger = { x: room.x / share, y: room.y / share, width: room.width / share, height: room.height / share };
  return [placeSlide(slide, tables, larger).placed, share];
}

/** The size for a text that may have more lines than its place in a template is high. One line always fits */
function shrink({ height, size }: TextRoom, heightOf: (size: number) => number): number {
  let smaller = size;
  while (smaller > size * SMALLEST && heightOf(smaller) > Math.max(height, smaller * LINE)) smaller -= 1;
  return smaller;
}

const titleSizeOf = ({ title }: Slide, room: TextRoom) =>
  shrink(room, (size) => linesOf(title.children, size, room.width) * size * TITLE_LINE);

const smallerThan = (room: TextRoom, size: number): Look => (size < room.size ? { size } : {});

const sum = (numbers: number[]) => numbers.reduce((sum, each) => sum + each, 0);

/** The line at one side of a cell. Without a width, there is none */
const edge = (side: "L" | "R" | "T" | "B", width = 0) =>
  `<a:ln${side} w="${emu(width)}">${width > 0 ? pale(width < 1 ? 25 : 100, "tx1") : "<a:noFill/>"}</a:ln${side}>`;

/** The one below the head is stronger. */
const lineBelow = (row: number) => (row < 0 ? 0 : row === 0 ? 1 : 0.5);
