// A diagram as shapes that others can move and write anew in PowerPoint.
import { widthOf } from "../../shared/columns.ts";
import type { DiagramLook, DiagramPart } from "../../shared/diagram.ts";
import type { Box } from "../../shared/slidePlaces.ts";
import { STACK, type Layout, type PlacedPart, type Point } from "../diagramLayout.ts";
import { colour, faint, NO_LINE, pale, type Units } from "./drawing.ts";
import { escape } from "./file.ts";
import { LINES } from "./slideParts.ts";
import { FREE_LIST, languageOf } from "./slideTexts.ts";

/** The colours that the stages share */
const HUES = 4;
/** The accent of a stage in the theme, from 0 on */
const accentOf = (stage: number) => stage % HUES;
/** How much higher a line of text is than its letters */
const LINE = 1.4;
/** On the ground of the slide */
const INK = colour("tx1");
const DIM = faint(65);
/** On the light ground of a part, also where the slides of a template are dark */
const PART_INK = colour("dk1");
const PART_DIM = pale(65);
const FLOW = colour("accent1");
/** Lighter by nine tenths */
const LIGHT = `<a:lumMod val="10000"/><a:lumOff val="90000"/>`;
const NO_FILL = "<a:noFill/>";
const RECTANGLE = `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`;
/** Of the corners, where the stages have colours */
const RADIUS = 8;

export type Drawn = {
  layout: Layout;
  look: DiagramLook;
  title: string;
  /** Points for one of its lengths */
  zoom: number;
  /** The chart of a part in its place, with this accent of the theme */
  chartIn: (part: DiagramPart, box: Box, accent: number) => string;
  /** Each thing on a slide has a number of its own. */
  nextId: () => number;
  units: Units;
};

/** Draws it in the middle of a box, as one group. */
export function shapesOf({ layout, look, title, zoom, chartIn, nextId, units }: Drawn, box: Box): string {
  const { emu, hundredths, placeOf } = units;
  const [width, height] = [layout.width * zoom, layout.height * zoom];
  const [left, top] = [box.x + (box.width - width) / 2, box.y + (box.height - height) / 2];
  const at = ({ x, y }: Point) => ({ x: left + x * zoom, y: top + y * zoom });
  const sized = (box: Box): Box => ({ ...at(box), width: box.width * zoom, height: box.height * zoom });
  const run = (text: string, size: number, fill: string, isBold = false) =>
    `<a:r><a:rPr lang="${languageOf(text)}" sz="${hundredths(size * zoom)}" b="${isBold ? 1 : 0}">${fill}</a:rPr><a:t>${escape(text)}</a:t></a:r>`;

  const shape = (name: string, looks: string, text = "", kind = "") =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${nextId()}" name="${escape(name)}"/><p:cNvSpPr${kind}/><p:nvPr/></p:nvSpPr><p:spPr>${looks}</p:spPr>${text}</p:sp>`;
  const label = (text: string, runs: string, box: Box) => {
    const body = `<a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"/>`;
    return shape(text, placeOf(sized(box)) + RECTANGLE + NO_FILL, `<p:txBody>${body}${FREE_LIST}<a:p>${runs}</a:p></p:txBody>`, ' txBox="1"');
  };
  const line = (name: string, points: Point[], look: string) => {
    const placed = points.map(at);
    const [xs, ys] = [placed.map(({ x }) => x), placed.map(({ y }) => y)];
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    const [wide, high] = [Math.max(...xs) - x, Math.max(...ys) - y];
    const steps = placed.map((point, index) => {
      const step = index === 0 ? "moveTo" : "lnTo";
      return `<a:${step}><a:pt x="${emu(point.x - x)}" y="${emu(point.y - y)}"/></a:${step}>`;
    });
    const path = `<a:path w="${emu(wide)}" h="${emu(high)}" fill="none">${steps.join("")}</a:path>`;
    const form = `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>${path}</a:pathLst></a:custGeom>`;
    return shape(name, placeOf({ x, y, width: wide, height: high }) + form + NO_FILL + look);
  };

  const isMainShown = look.colours === "main";
  const stroke = (width: number, fill: string, end = "") => `<a:ln w="${emu(width * zoom)}">${fill}${end}</a:ln>`;
  function lookOf({ outside, stage, isMain, width, height }: PlacedPart): string {
    if (look.colours === "stage") {
      const hue = `accent${accentOf(stage) + 1}`;
      const corner = Math.round((RADIUS / Math.min(width, height)) * 100_000);
      const form = `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${corner}"/></a:avLst></a:prstGeom>`;
      return form + (outside ? pale(7) + stroke(1.5, DIM) : colour(hue, LIGHT) + stroke(1.5, colour(hue)));
    }
    // Who isn't part of the system has no line around it.
    if (outside) return RECTANGLE + pale(5) + NO_LINE;
    return RECTANGLE + colour("lt1") + (isMain && isMainShown ? stroke(1.8, FLOW) : stroke(1.1, INK));
  }

  const stages = layout.stages.flatMap(({ stage: { name }, label: { x, y, size }, band }) => [
    line(`${name} (line)`, band, isMainShown ? stroke(1.4, INK) : stroke(1, faint(15))),
    label(name, run(name, size, isMainShown ? INK : DIM, true), { x, y: y - size * 1.05, width: widthOf(name, size), height: size * LINE }),
  ]);
  const arrows = layout.arrows
    .flatMap(({ arrow, lines }) => lines.map((each) => ({ ...each, name: arrow.says || "Arrow" })))
    // The main way lies above the others.
    .toSorted((a, b) => Number(a.isMain) - Number(b.isMain))
    .map(({ points, isMain, name }) => {
      const tip = (size: string) => `<a:tailEnd type="triangle" w="${size}" len="${size}"/>`;
      if (isMain && isMainShown) return line(name, points, stroke(2.6, FLOW, tip("med")));
      return line(name, points, look.colours === "stage" ? stroke(1.4, DIM, tip("lg")) : stroke(1.1, INK, tip("lg")));
    });
  const says = layout.arrows.flatMap(({ arrow, label: placed }) =>
    placed ? [label(arrow.says, run(arrow.says, placed.size, INK), { ...placed, height: placed.size * LINE })] : [],
  );
  const parts = layout.parts.flatMap((placed) => {
    const { part, x, y, lines, many, chart } = placed;
    const looks = lookOf(placed);
    const isCentred = look.colours === "stage";
    const sizeOf = (kind: string) => lines.find((line) => line.kind === kind)?.size;
    const [name, note, tech] = [sizeOf("name"), sizeOf("note"), sizeOf("tech")];
    const texts = [
      (name ? run(part.name, name, PART_INK, true) : "") + (many ? run(` \u00D7${part.many}`, many.size, PART_DIM) : ""),
      note ? run(part.note, note, PART_DIM) : "",
      tech ? run(part.tech, tech, PART_DIM) : "",
    ];
    const place = `<a:pPr algn="${isCentred ? "ctr" : "l"}"><a:lnSpc><a:spcPct val="${LINES}"/></a:lnSpc></a:pPr>`;
    const paragraphs = texts.filter(Boolean).map((text) => `<a:p>${place}${text}</a:p>`);
    const edge = isCentred ? 0 : emu((lines[0]!.x - x) * zoom);
    // Above its chart, if it has one
    const body = `<a:bodyPr wrap="square" lIns="${edge}" tIns="${chart ? emu(5) : 0}" rIns="0" bIns="0" anchor="${chart ? "t" : "ctr"}"/>`;
    return [
      ...(many ? [shape(`${part.name} (behind)`, placeOf(sized({ ...placed, x: x + STACK, y: y - STACK })) + looks)] : []),
      shape(part.name, placeOf(sized(placed)) + looks, `<p:txBody>${body}${FREE_LIST}${paragraphs.join("")}</p:txBody>`),
      ...(chart ? [chartIn(part, sized(chart), isCentred ? accentOf(placed.stage) : 0)] : []),
    ];
  });

  const whole = { x: left, y: top, width, height };
  // The lengths in the group are those of the slide.
  const inside = `<a:chOff x="${emu(left)}" y="${emu(top)}"/><a:chExt cx="${emu(width)}" cy="${emu(height)}"/>`;
  const about = `<p:cNvPr id="${nextId()}" name="${escape(title)}" descr="${escape(title)}"/>`;
  const shapes = [...stages, ...arrows, ...says, ...parts].join("");
  return `<p:grpSp><p:nvGrpSpPr>${about}<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${placeOf(whole, "a:xfrm", inside)}</p:grpSpPr>${shapes}</p:grpSp>`;
}
