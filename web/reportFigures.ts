// Reads what a report shows from other files of its project, to write it in a form that others can open.
import type { RootContent } from "mdast";
import { isDiagram } from "../shared/diagram.ts";
import { toFigure, toGraph, type Figure } from "../shared/figures.ts";
import { defineGraph } from "../shared/graph.ts";
import { locales, type Language } from "../shared/locales/index.ts";
import { explain } from "../shared/problems.ts";
import { nameOf } from "../shared/projects.ts";
import { fetchDrawn, fetchFigure, toProblem, type FigurePlace } from "./api.ts";
import { formatExactly } from "./dates.ts";
import { pictureOf, type Seen } from "./diagramPicture.tsx";
import type { ReportFigure } from "./office/report.ts";

/** Nobody reads more rows than this on paper */
const MOST_ROWS = 100;

/** Says where numbers are from, for somebody who doesn't have the app */
export const sourceOf = (file: string, updatedAt: string, language: Language) =>
  nameOf(file) + locales[language].figure.savedAt(formatExactly(updatedAt, language));

/** What each paragraph stands for that names another file. What can't be shown says why. */
export async function readFigures(content: RootContent[], place: FigurePlace, seen: Seen): Promise<Map<RootContent, ReportFigure>> {
  const texts = locales[seen.language];

  async function read(figure: Figure, title: string, address: string): Promise<ReportFigure> {
    const { file, chart } = figure;
    const about = (updatedAt: string, more = "") => {
      return { title, source: sourceOf(file, updatedAt, seen.language) + more };
    };
    if (isDiagram(file)) {
      const drawn = await fetchDrawn(address, place);
      return { kind: "picture", ...about(drawn.updatedAt), ...(await pictureOf(drawn, { ...place, file }, seen)) };
    }
    const data = await fetchFigure(address, place);
    if (chart) return { kind: "chart", ...about(data.updatedAt), definition: await defineGraph(toGraph(data, chart)) };
    const left = data.rows.length - 1 - MOST_ROWS;
    const more = left > 0 ? texts.figure.firstRows(MOST_ROWS, data.rows.length - 1) : "";
    return { kind: "table", ...about(data.updatedAt, more), rows: data.rows.slice(0, MOST_ROWS + 1) };
  }

  const found = content.map(async (node): Promise<[RootContent, ReportFigure][]> => {
    // Within a sentence, there is no place for one.
    if (node.type !== "paragraph" || node.children.length !== 1) return [];
    const [picture] = node.children;
    const figure = picture!.type === "image" ? toFigure(picture.url, place.file) : null;
    if (picture!.type !== "image" || !figure) return [];
    const title = picture.alt ?? "";
    try {
      return [[node, await read(figure, title, picture.url)]];
    } catch (error) {
      const reason = explain(texts, toProblem(error));
      return [[node, { kind: "none", reason: texts.figure.failed(title || nameOf(figure.file), reason) }]];
    }
  });
  return new Map((await Promise.all(found)).flat());
}
