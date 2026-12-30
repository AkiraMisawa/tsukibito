import { figuresIn, toGraph, type Figure, type FigureData } from "../shared/figures.ts";
import { defineGraph } from "../shared/graph.ts";
import { nameOf } from "../shared/projects.ts";
import { rowsOf } from "./origins.ts";
import type { Projects } from "./projects.ts";
import { isSpreadsheet, readSheet } from "./spreadsheets.ts";

const isReport = (file: string) => /\.md$/i.test(file);

/**
 * Reads what a report draws. For an earlier version of it, `at` is when that was written: then it is
 * what the file held at that time, or the first that is known of it.
 */
export async function readFigure(
  projects: Projects,
  id: string,
  { file, sheet, chart }: Figure,
  at?: string,
): Promise<FigureData> {
  const versions = projects.versions(id, file);
  const { version, updatedAt } =
    (at === undefined ? versions[0] : versions.find((each) => each.updatedAt <= at)) ?? versions.at(-1)!;
  const { bytes } = projects.readBytes(id, file, version);
  const table = isSpreadsheet(file)
    ? await readSheet(bytes, sheet, chart !== undefined)
    : { rows: await rowsOf(bytes, nameOf(file)) };
  // Empty lines would count as rows.
  return { ...table, rows: table.rows.filter((cells) => cells.some(Boolean)), updatedAt };
}

/** What a model has to know after it has saved a file: what a report can't draw, or which reports draw the file */
export async function noteFigures(projects: Projects, id: string, file: string): Promise<string[]> {
  if (!isReport(file)) return noteReports(projects, id, file);
  return tryFigures(projects, id, figuresIn(projects.read(id, file) ?? "", file));
}

/** Says of each figure that can't be drawn why. */
export async function tryFigures(projects: Projects, id: string, figures: Figure[]): Promise<string[]> {
  const problems = figures.map(async (figure) => {
    try {
      const data = await readFigure(projects, id, figure);
      if (figure.chart) await defineGraph(toGraph(data, figure.chart));
      return [];
    } catch (error) {
      return [`${nameOf(figure.file)} can't be shown: ${(error as Error).message}`];
    }
  });
  return (await Promise.all(problems)).flat();
}

function noteReports(projects: Projects, id: string, file: string): string[] {
  const reports = projects
    .files(id)
    .filter((each) => isReport(each.file))
    .filter((each) => figuresIn(projects.read(id, each.file) ?? "", each.file).some((figure) => figure.file === file));
  return reports.map((each) => `${each.file} shows it. Check that its text still holds`);
}
