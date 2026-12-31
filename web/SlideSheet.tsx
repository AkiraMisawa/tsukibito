import type { List, PhrasingContent } from "mdast";
import { useMemo, type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { columnWidths } from "../shared/columns.ts";
import { nameOf } from "../shared/projects.ts";
import {
  CAPTION,
  CELL_EDGE,
  cellsOf,
  placeSlide,
  ROW,
  type Box,
  type Placed,
} from "../shared/slidePlaces.ts";
import { isText, type Slide, type SlideText } from "../shared/slides.ts";
import { useAppearance } from "./appearance.ts";
import { DiagramIn, measureWith } from "./DiagramDrawing.tsx";
import { FixedChart } from "./GraphView.tsx";
import { useTexts } from "./language.ts";
import { runsOf } from "./office/runs.ts";
import type { Passage } from "./passages.ts";
import { fitDiagram } from "./slideDiagrams.ts";
import { commonRange, toSlideChart, type Range } from "./slideCharts.ts";
import { tablesOf, type SlideFigure, type SlideFigures } from "./slideFigures.ts";
import { toTable } from "./table.ts";

type Props = {
  slide: Slide;
  number: number;
  figures: SlideFigures;
  /** Shows something of the slide together with what the user can do with it */
  around?: (passage: Passage, content: ReactNode) => ReactNode;
};

/** A slide, as large as the place it stands in. All lengths in it are points, as in PowerPoint */
export function SlideSheet({ slide, number, figures, around = (_, content) => content }: Props) {
  const { title, placed } = useMemo(() => placeSlide(slide, tablesOf(figures)), [slide, figures]);
  const isContent = slide.kind === "content";
  return (
    <div className="slide" data-kind={slide.kind}>
      <div className="slide-sheet">
        <div className="slide-title" style={toStyle(title)}>
          {around(passageOf([slide.title]), <h3><Runs nodes={slide.title.children} /></h3>)}
        </div>
        {placed.map((each, index) => (
          <div key={index} className={`slide-${each.kind}`} style={toStyle(each)}>
            {around(passageOf(each.kind === "text" ? each.nodes : [each.node]), <Part placed={each} slide={slide} figures={figures} />)}
          </div>
        ))}
        {isContent && <small className="slide-number" data-number={number} />}
      </div>
    </div>
  );
}

const toStyle = ({ x, y, width, height, size }: Box & { size: number }): CSSProperties => ({
  left: x,
  top: y,
  width,
  height,
  fontSize: size,
});

type Written = { position?: { start: { offset?: number }; end: { offset?: number } } };

/** Where in the text something stands */
export const passageOf = (nodes: Written[]): Passage => ({
  start: nodes[0]!.position!.start.offset!,
  end: nodes.at(-1)!.position!.end.offset!,
});

type PartProps = { placed: Placed; slide: Slide; figures: SlideFigures };

function Part({ placed, slide, figures }: PartProps) {
  switch (placed.kind) {
    case "heading":
      return <h4><Runs nodes={placed.node.children} /></h4>;
    case "text":
      return <SlideTexts nodes={placed.nodes} />;
    case "table": {
      const contents = placed.node.children.map((row) => row.children.map((cell) => <Runs nodes={cell.children} />));
      return <SlideTable texts={cellsOf(placed.node)} contents={contents} size={placed.size} width={placed.width} />;
    }
    case "figure": {
      const { alt, url } = placed.node;
      const figure = figures.get(url);
      const range = figure?.kind === "chart" ? commonRange(slide, figures, figure.file) : undefined;
      return <Figure title={alt ?? ""} address={url} figure={figure} box={placed} range={range} />;
    }
  }
}

type FigureProps = {
  title: string;
  address: string;
  figure: SlideFigure | undefined;
  box: Box & { size: number };
  /** For a chart that stands beside others of the same file */
  range?: Range;
};

function Figure({ title, address, figure, box, range }: FigureProps) {
  const texts = useTexts().figure;
  // It has yet to be read.
  if (!figure) return null;
  if (figure.kind === "none") return <p className="slide-missing">{texts.failed(title || nameOf(address), figure.reason)}</p>;
  const room = { width: box.width, height: box.height - (title ? CAPTION : 0) };
  return (
    <figure>
      {title && <figcaption style={{ height: CAPTION }}>{title}</figcaption>}
      {figure.kind === "table" ? (
        <SlideTable texts={figure.rows} contents={figure.rows} size={box.size} width={box.width} />
      ) : figure.kind === "chart" ? (
        <SlideChart title={title || nameOf(figure.file)} definition={figure.definition} range={range} {...room} />
      ) : (
        <SlideDiagram title={title || figure.diagram.title} figure={figure} {...room} />
      )}
    </figure>
  );
}

type ChartProps = ComponentProps<typeof FixedChart> & { range?: Range };

function SlideChart({ title, definition, width, height, range }: ChartProps) {
  const fitting = useMemo(
    () => toSlideChart(definition, { width, height }, range),
    [definition, width, height, range?.from, range?.to],
  );
  return <FixedChart title={title} definition={fitting} width={width} height={height} />;
}

type DiagramProps = { title: string; figure: SlideFigure & { kind: "diagram" }; width: number; height: number };

function SlideDiagram({ title, figure: { diagram, look, charts }, width, height }: DiagramProps) {
  const appearance = useAppearance();
  const measure = useMemo(() => measureWith(appearance), [appearance.font, appearance.codeFont]);
  const { look: fitting, zoom } = useMemo(
    () => fitDiagram(diagram, look, measure, { width, height }),
    [diagram, look, measure, width, height],
  );
  return (
    <div className="slide-diagram" style={{ height }}>
      <DiagramIn diagram={diagram} title={title} charts={charts} look={fitting} zoom={zoom} room={width} measure={measure} />
    </div>
  );
}

type TableProps = {
  texts: string[][];
  /** The same as it is shown */
  contents: ReactNode[][];
  size: number;
  width: number;
};

/** Everything in it is seen at once, and others get it like that, so that it is no grid. */
function SlideTable({ texts, contents, size, width }: TableProps) {
  const [head = [], ...rows] = texts;
  if (head.length === 0) return null;
  const widths = columnWidths(texts, { size, width, edges: 2 * CELL_EDGE });
  const { columns } = toTable(head, rows);
  const sideOf = (column: number) => (columns[column]!.number ? ({ textAlign: "right" } as const) : undefined);
  const [headings, ...others] = contents;
  return (
    <table style={{ width: widths.reduce((sum, each) => sum + each, 0), fontSize: size, "--row": `${ROW * size}px` } as CSSProperties}>
      <colgroup>
        {widths.map((width, column) => (
          <col key={column} style={{ width }} />
        ))}
      </colgroup>
      <thead>
        <tr>
          {headings!.map((content, column) => (
            <th key={column} style={sideOf(column)}>{content}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {others.map((row, index) => (
          <tr key={index}>
            {head.map((_, column) => (
              <td key={column} style={sideOf(column)}>{row[column]}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Paragraphs and lists */
export const SlideTexts = ({ nodes }: { nodes: SlideText[] }) =>
  nodes.map((node, index) => (node.type === "list" ? <SlideList key={index} list={node} /> : <p key={index}><Runs nodes={node.children} /></p>));

function SlideList({ list: { ordered, start, children } }: { list: List }) {
  const items = children.map(({ checked, children }, index) => (
    <li key={index} className={checked == null ? undefined : "checked"}>
      {checked != null && (checked ? "\u2611 " : "\u2610 ")}
      <SlideTexts nodes={children.filter(isText)} />
    </li>
  ));
  return ordered ? <ol start={start ?? 1}>{items}</ol> : <ul>{items}</ul>;
}

/** A passage of the text, with its looks */
const Runs = ({ nodes }: { nodes: PhrasingContent[] }) =>
  runsOf(nodes).map(({ text, bold, italic, struck, code, link }, index) => {
    if (text === "\n") return <br key={index} />;
    let content: ReactNode = text;
    if (code) content = <code>{content}</code>;
    if (struck) content = <del>{content}</del>;
    if (italic) content = <em>{content}</em>;
    if (bold) content = <strong>{content}</strong>;
    return link ? (
      <a key={index} href={link} target="_blank" rel="noreferrer">{content}</a>
    ) : (
      <span key={index}>{content}</span>
    );
  });
