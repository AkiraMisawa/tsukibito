// Writes a report as a file of Word, with headings, lists, tables and charts that others can go on with there.
import type { ChartDefinition } from "@ex-grid/chart";
import type { AlignType, List, ListItem, PhrasingContent, RootContent } from "mdast";
import { columnWidths } from "../../shared/columns.ts";
import type { Written } from "../../shared/markdown.ts";
import { toTable } from "../table.ts";
import { addChart, chartFrame } from "./chart.ts";
import { DRAWING, emu } from "./drawing.ts";
import { escape } from "./file.ts";
import { lookOf, TWENTIETHS, type ReportFrame, type StyleName } from "./reportParts.ts";
import { markOf, plainText, runsOf, type Run } from "./runs.ts";

/** What stands where the text names another file of the project */
export type ReportFigure =
  | { kind: "none"; reason: string }
  | ({ title: string; source: string } & (
      | { kind: "chart"; definition: ChartDefinition }
      | { kind: "table"; rows: string[][] }
      /** A PNG. The size is in points */
      | { kind: "picture"; bytes: Uint8Array; width: number; height: number }
    ));

const PICTURE = "http://schemas.openxmlformats.org/drawingml/2006/picture";
/** Of the width of a chart */
const CHART_HEIGHT = 0.48;
const CHART_TEXT = 9;
/** Of a page, so that the title and the source of a picture stand on the same one */
const HIGHEST = 0.85;
const [LINE, GROUND, INK] = ["BFC4CB", "F4F5F6", "17191C"];
const TABLE_TEXT = 9.5;
/** Beside the text of a cell, in points */
const CELL_EDGE = 4;
/** A table with more rows than this can begin on one page and end on another */
const MOST_ROWS_TOGETHER = 15;
/** Of a list in points, for each level */
const INDENT = 21;
const HANGING = 16;
const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8];

/** Far from the numbers of the drawings that a template has beside the text */
const FIRST_DRAWING = 1000;

type Depth = 1 | 2 | 3 | 4 | 5 | 6;
type Cell = { text: string; runs: Run[] };

/** `figures` has what the paragraphs of `content` stand for that name another file. The report is written into `frame` */
export function writeReport(
  { content, notes }: Written,
  figures: ReadonlyMap<RootContent, ReportFigure>,
  frame: ReportFrame,
): Uint8Array<ArrayBuffer> {
  new ReportWriter(figures, frame).write(content, notes);
  return frame.file.save();
}

class ReportWriter {
  readonly #frame: ReportFrame;
  readonly #figures: ReadonlyMap<RootContent, ReportFigure>;
  /** The lists with numbers: how deep each stands, and where it begins */
  readonly #numbered: { level: number; start: number }[] = [];
  /** Charts and pictures so far */
  #drawings = 0;

  constructor(figures: ReadonlyMap<RootContent, ReportFigure>, frame: ReportFrame) {
    this.#figures = figures;
    this.#frame = frame;
  }

  write(content: RootContent[], notes: Written["notes"]): void {
    // Most reports begin with their title, and the headings below it are one level deeper in Markdown.
    const [first] = content;
    const tops = content.filter((node) => node.type === "heading" && node.depth === 1);
    const isTitled = tops.length === 1 && tops[0] === first;
    const blocks = content.map((node) => {
      if (node.type !== "heading") return this.#block(node, 0);
      const depth = node.depth - Number(isTitled);
      return this.#styled(depth === 0 ? "Title" : `Heading${depth as Depth}`, this.#runs(node.children));
    });
    const items = notes.map(({ children }): ListItem => ({ type: "listItem", children }));
    const below = notes.length > 0 ? RULE + this.#list({ type: "list", ordered: true, children: items }, 0) : "";
    this.#frame.finish(blocks.join("") + below, this.#lists());
  }

  #styled = (style: StyleName, runs: string, place?: Place) => paragraph(runs, { ...place, style: this.#frame.styles[style] });

  #block(node: RootContent, level: number): string {
    const figure = this.#figures.get(node);
    if (figure) return this.#figure(figure);
    switch (node.type) {
      case "heading":
        return paragraph(this.#runs(node.children, { isBold: true }));
      case "paragraph":
        return paragraph(this.#runs(node.children), { left: level * INDENT });
      case "list":
        return this.#list(node, level);
      case "table": {
        const cells = node.children.map(({ children }) =>
          children.map(({ children }): Cell => ({ text: plainText(children), runs: runsOf(children) })),
        );
        return this.#table(cells, node.align ?? []);
      }
      case "blockquote":
        return node.children
          .map((child) => (child.type === "paragraph" ? this.#styled("Quote", this.#runs(child.children)) : this.#block(child, level)))
          .join("");
      case "code":
        return node.value
          .split("\n")
          .map((text, index, { length }) => {
            const after = index === length - 1 ? undefined : 0;
            return paragraph(this.#run({ text, code: true }), { ground: GROUND, after, left: level * INDENT });
          })
          .join("");
      case "html":
        return paragraph(this.#run({ text: node.value }));
      case "thematicBreak":
        return RULE;
      // Definitions and notes stand elsewhere, and all others within a passage.
      default:
        return "";
    }
  }

  #list({ ordered, start, children }: List, depth: number): string {
    const level = Math.min(depth, LEVELS.length - 1);
    // All lists without numbers are the first one. Each one with numbers has its own after that, so that it begins anew.
    const number = this.#frame.firstList + (ordered ? this.#numbered.push({ level, start: start ?? 1 }) : 0);
    const write = ({ checked, children: parts }: ListItem, index: number) => {
      const isLast = depth === 0 && index === children.length - 1 && parts.length === 1;
      const mark = markOf(checked);
      return parts.map((child, place) => {
        if (child.type !== "paragraph" || place > 0) return this.#block(child, depth + 1);
        const runs = runsOf(child.children);
        return paragraph(this.#join(mark ? [{ text: mark }, ...runs] : runs), { list: { number, level }, after: isLast ? undefined : 3 });
      });
    };
    return children.flatMap(write).join("");
  }

  #figure(figure: ReportFigure): string {
    if (figure.kind === "none") return this.#styled("Source", this.#run({ text: figure.reason }));
    const { title } = figure;
    const caption = title && this.#styled("Caption", this.#run({ text: title }), { isTight: true });
    const source = this.#styled("Source", this.#run({ text: figure.source }));
    return caption + this.#content(figure) + source;
  }

  #content(figure: Exclude<ReportFigure, { kind: "none" }>): string {
    if (figure.kind === "table") {
      if (figure.rows.length === 0) return "";
      return this.#table(figure.rows.map((row) => row.map((text) => ({ text, runs: [{ text }] }))));
    }
    const { file, main, area } = this.#frame;
    const number = FIRST_DRAWING + this.#drawings++;
    if (figure.kind === "chart") {
      const path = addChart(file, "word", figure.definition, { size: CHART_TEXT });
      const frame = chartFrame(file.relate(main, "chart", path));
      return drawing(number, figure.title, { width: area.width, height: area.width * CHART_HEIGHT }, frame);
    }
    const path = file.free("word/media/picture#.png");
    file.addMedia(path, "image/png", figure.bytes);
    const id = file.relate(main, "image", path);
    const scale = Math.min(1, area.width / figure.width, (area.height * HIGHEST) / figure.height);
    const size = { width: figure.width * scale, height: figure.height * scale };
    return drawing(number, figure.title, size, pictureFrame(id, figure.title, size));
  }

  #table(rows: Cell[][], align: AlignType[] = []): string {
    const texts = rows.map((row) => row.map(({ text }) => text));
    const [head = [], ...others] = texts;
    const { columns } = toTable(head, others);
    const widths = columnWidths(texts, { size: TABLE_TEXT, width: this.#frame.area.width, edges: 2 * CELL_EDGE }).map(toTwentieths);
    const written = rows.map((row, line) => {
      const isHead = line === 0;
      const isTight = line < rows.length - 1 && (rows.length <= MOST_ROWS_TOGETHER || isHead);
      const cells = widths.map((width, column) => {
        const border = `<w:bottom w:val="single" w:sz="${isHead ? 8 : 4}" w:space="0" w:color="${isHead ? INK : LINE}"/>`;
        const side = align[column] ?? (columns[column]!.number ? "right" : "left");
        const text = this.#join(row[column]?.runs ?? [], { isBold: isHead, size: TABLE_TEXT });
        const content = `<w:p><w:pPr>${isTight ? "<w:keepNext/>" : ""}<w:spacing w:before="40" w:after="40" w:line="260" w:lineRule="auto"/><w:jc w:val="${side}"/></w:pPr>${text}</w:p>`;
        return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:tcBorders>${border}</w:tcBorders><w:vAlign w:val="center"/></w:tcPr>${content}</w:tc>`;
      });
      return `<w:tr><w:trPr><w:cantSplit/>${isHead ? "<w:tblHeader/>" : ""}</w:trPr>${cells.join("")}</w:tr>`;
    });
    const edge = `w:w="${toTwentieths(CELL_EDGE)}" w:type="dxa"`;
    const all = widths.reduce((sum, width) => sum + width, 0);
    const about = `<w:tblPr><w:tblW w:w="${all}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left ${edge}/><w:right ${edge}/></w:tblCellMar></w:tblPr>`;
    const grid = `<w:tblGrid>${widths.map((width) => `<w:gridCol w:w="${width}"/>`).join("")}</w:tblGrid>`;
    return `<w:tbl>${about}${grid}${written.join("")}</w:tbl>${GAP}`;
  }

  #runs = (nodes: PhrasingContent[], look?: Look) => this.#join(runsOf(nodes), look);
  #join = (runs: Run[], look?: Look) => runs.map((run) => this.#run(run, look)).join("");

  #run({ text, link, ...marks }: Run, look: Look = {}): string {
    if (text === "\n") return "<w:r><w:br/></w:r>";
    const { bold, italic, struck, code, raised } = marks;
    const looks = [
      link ? `<w:rStyle w:val="${this.#frame.styles.Hyperlink}"/>` : "",
      code ? `<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>` : "",
      look.isBold || bold ? "<w:b/>" : "",
      italic ? "<w:i/>" : "",
      struck ? "<w:strike/>" : "",
      lookOf({ size: look.size }),
      raised ? `<w:vertAlign w:val="superscript"/>` : "",
    ].join("");
    const run = `<w:r>${looks && `<w:rPr>${looks}</w:rPr>`}<w:t xml:space="preserve">${escape(text)}</w:t></w:r>`;
    return link ? `<w:hyperlink r:id="${this.#frame.file.link(this.#frame.main, link)}">${run}</w:hyperlink>` : run;
  }

  /** How the lists look, and where each one with numbers begins */
  #lists(): { looks: string; lists: string } {
    const { firstList, firstListLook } = this.#frame;
    const levels = (format: string, textAt: (level: number) => string) =>
      LEVELS.map((level) => {
        const place = `<w:ind w:left="${toTwentieths(INDENT * (level + 1))}" w:hanging="${toTwentieths(HANGING)}"/>`;
        return `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${textAt(level)}"/><w:lvlJc w:val="left"/><w:pPr>${place}</w:pPr></w:lvl>`;
      }).join("");
    const kinds = [levels("bullet", (level) => (level % 2 ? "\u2013" : "\u2022")), levels("decimal", (level) => `%${level + 1}.`)];
    const looks = kinds.map(
      (levels, kind) => `<w:abstractNum w:abstractNumId="${firstListLook + kind}"><w:multiLevelType w:val="hybridMultilevel"/>${levels}</w:abstractNum>`,
    );
    const numbered = this.#numbered.map(({ level, start }, index) => {
      const begin = `<w:lvlOverride w:ilvl="${level}"><w:startOverride w:val="${start}"/></w:lvlOverride>`;
      return `<w:num w:numId="${firstList + 1 + index}"><w:abstractNumId w:val="${firstListLook + 1}"/>${begin}</w:num>`;
    });
    const bullets = `<w:num w:numId="${firstList}"><w:abstractNumId w:val="${firstListLook}"/></w:num>`;
    return { looks: looks.join(""), lists: bullets + numbered.join("") };
  }
}

type Look = { isBold?: boolean; size?: number };

type Place = {
  /** The id of a style */
  style?: string;
  list?: { number: number; level: number };
  /** The colour behind it */
  ground?: string;
  /** Whether it stands on the page of what follows, also where the style of a template doesn't say so */
  isTight?: boolean;
  /** Whether it holds a drawing, which is tight, too, and has no gap */
  isDrawing?: boolean;
  /** The space below it in points. Without this, that of its style */
  after?: number;
  /** In points */
  left?: number;
};

const toTwentieths = (points: number) => Math.round(points * TWENTIETHS);

/** The order of what describes it is fixed. */
function paragraph(runs: string, { style, list, ground, isTight, isDrawing, after, left }: Place = {}): string {
  const about = [
    style ? `<w:pStyle w:val="${style}"/>` : "",
    isTight || isDrawing ? "<w:keepNext/>" : "",
    list ? `<w:numPr><w:ilvl w:val="${list.level}"/><w:numId w:val="${list.number}"/></w:numPr>` : "",
    ground ? `<w:shd w:val="clear" w:color="auto" w:fill="${ground}"/>` : "",
    // Lines higher than what stands in them would leave a gap above a drawing.
    isDrawing ? `<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>` : "",
    after === undefined ? "" : `<w:spacing w:after="${toTwentieths(after)}"/>`,
    left ? `<w:ind w:left="${toTwentieths(left)}"/>` : "",
  ].join("");
  return `<w:p>${about && `<w:pPr>${about}</w:pPr>`}${runs}</w:p>`;
}

const RULE = `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="${LINE}"/></w:pBdr></w:pPr></w:p>`;
/** Word joins two tables without anything between them. */
const GAP = `<w:p><w:pPr><w:spacing w:after="0" w:line="160" w:lineRule="exact"/></w:pPr></w:p>`;

type Size = { width: number; height: number };
const extent = ({ width, height }: Size) => `cx="${emu(width)}" cy="${emu(height)}"`;

/** The title is for whoever can't see it. */
function drawing(number: number, title: string, size: Size, graphic: string): string {
  const about = `<wp:docPr id="${number}" name="Figure ${number}" descr="${escape(title)}"/><wp:cNvGraphicFramePr/>`;
  const inline = `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${extent(size)}/>${about}${graphic}</wp:inline>`;
  return paragraph(`<w:r><w:drawing>${inline}</w:drawing></w:r>`, { isDrawing: true });
}

const pictureFrame = (id: string, title: string, size: Size) => {
  const about = `<pic:nvPicPr><pic:cNvPr id="0" name="${escape(title)}"/><pic:cNvPicPr/></pic:nvPicPr>`;
  const fill = `<pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`;
  const shape = `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${extent(size)}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`;
  return `<a:graphic xmlns:a="${DRAWING}"><a:graphicData uri="${PICTURE}"><pic:pic xmlns:pic="${PICTURE}">${about}${fill}${shape}</pic:pic></a:graphicData></a:graphic>`;
};
