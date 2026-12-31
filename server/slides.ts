import { isDiagram } from "../shared/diagram.ts";
import { toFigure } from "../shared/figures.ts";
import { addressesOn, placeSlide } from "../shared/slidePlaces.ts";
import { readSlides, type SlideProblem } from "../shared/slides.ts";
import { listSome, readFigure, tryFigures } from "./figures.ts";
import type { Projects } from "./projects.ts";

const REASONS: Record<SlideProblem["reason"], string> = {
  "before-first": "it stands before the first heading",
  "no-place": "a slide has a place only for text, lists, tables and figures, and a cover only for text",
};

/** What a model has to know after it has saved slides: what is on none of them, and what doesn't fit */
export async function noteSlides(projects: Projects, id: string, file: string): Promise<string[]> {
  const { slides, problems } = readSlides(projects.read(id, file) ?? "");
  const tables = new Map<string, string[][]>();
  const failures: string[] = [];
  for (const address of addressesOn(slides)) {
    const figure = toFigure(address, file);
    if (!figure) {
      failures.push(`${address} is no CSV or Excel file and no diagram of the project`);
      continue;
    }
    const found = await tryFigures(projects, id, [figure]);
    failures.push(...found);
    const isTable = !isDiagram(figure.file) && !figure.chart;
    if (isTable && found.length === 0) tables.set(address, (await readFigure(projects, id, figure)).rows);
  }
  const full = slides.flatMap((slide, index) => (placeSlide(slide, tables).isTooMuch ? [index + 1] : []));
  return listSome([
    ...(slides.length === 0 ? ["There is no slide in it"] : []),
    ...problems.map(({ line, reason }) => `What begins in line ${line} is on no slide: ${REASONS[reason]}`),
    ...full.map((number) => `Slide ${number} holds more than fits on it. Shorten it or make two of it`),
    ...failures,
  ]);
}
