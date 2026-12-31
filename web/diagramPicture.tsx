import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { lookOf, readDiagram, type Looks } from "../shared/diagram.ts";
import type { DiagramData } from "../shared/figures.ts";
import { locales, type Language } from "../shared/locales/index.ts";
import type { FigurePlace } from "./api.ts";
import type { Appearance } from "./appearance.ts";
import { DiagramIn, fontOf, measureWith } from "./DiagramDrawing.tsx";
import { lookInReport, WIDTH_IN_REPORT } from "./DiagramView.tsx";
import { LanguageContext } from "./language.ts";
import { readPartCharts } from "./partCharts.ts";
import { drawDiagram, SCALE, toPng } from "./pictures.ts";

/** How the user sees the app */
export type Seen = { language: Language; appearance: Appearance; looks: Looks };

/** Points for a pixel */
const POINTS = 0.75;

/** A diagram as a report shows it, however wide the screen is. `place` is its own. The size is in points */
export async function pictureOf({ text, look: chosen }: DiagramData, place: FigurePlace, { language, appearance, looks }: Seen) {
  const texts = locales[language];
  const { diagram } = readDiagram(text);
  const parts = diagram.stages.flatMap(({ parts }) => parts);
  if (parts.length === 0) throw new Error(texts.project.diagram.empty);
  const look = lookOf(lookInReport(chosen), looks);
  const { charts } = await readPartCharts(look.charts ? parts.flatMap(({ chart }) => chart ?? []) : [], place, texts);
  // The browser fetches only the letters that it has drawn so far, and others would be measured in another font.
  await Promise.all((["name", "note", "tech"] as const).map((kind) => document.fonts.load(fontOf(appearance, kind, 16), text)));

  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-9999px";
  document.body.append(host);
  const root = createRoot(host);
  try {
    const drawing = { diagram, look, charts, title: diagram.title, room: WIDTH_IN_REPORT, zoom: 1, measure: measureWith(appearance) };
    flushSync(() =>
      root.render(
        <LanguageContext value={language}>
          <DiagramIn {...drawing} />
        </LanguageContext>,
      ),
    );
    const canvas = await drawDiagram(host.querySelector<HTMLElement>(".diagram")!);
    const [width, height] = [canvas.width, canvas.height].map((pixels) => (pixels / SCALE) * POINTS);
    return { bytes: new Uint8Array(await (await toPng(canvas)).arrayBuffer()), width: width!, height: height! };
  } finally {
    root.unmount();
    host.remove();
  }
}
