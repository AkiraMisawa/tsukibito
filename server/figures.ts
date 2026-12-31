import { isDiagram } from "../shared/diagram.ts";
import { figuresIn, toGraph, type DiagramData, type Figure, type FigureData } from "../shared/figures.ts";
import { defineGraph } from "../shared/graph.ts";
import { nameOf, type FileVersion } from "../shared/projects.ts";
import { isDeck } from "../shared/slides.ts";
import { rowsOf } from "./origins.ts";
import type { Projects } from "./projects.ts";
import { isSpreadsheet, readSheet } from "./spreadsheets.ts";

/** Whether a file shows others, as reports and slides do */
const showsFigures = (file: string) => /\.md$/i.test(file) || isDeck(file);
/** Answers to a model must not grow with what it has written */
const MAX_LISTED = 10;

/**
 * Finds the version of a file that a report draws. For an earlier version of the report, `at` is when that
 * was written: then it is what the file held at that time, or the first that is known of it.
 */
function versionFor(projects: Projects, id: string, file: string, at?: string): FileVersion {
  const versions = projects.versions(id, file);
  return (at === undefined ? versions[0] : versions.find((each) => each.updatedAt <= at)) ?? versions.at(-1)!;
}

/** Reads the diagram in a report. */
export function readDrawn(projects: Projects, id: string, file: string, at?: string): DiagramData {
  const { version, updatedAt } = versionFor(projects, id, file, at);
  const { look } = projects.files(id).find((each) => each.file === file)!;
  return { text: projects.read(id, file, version) ?? "", look, updatedAt };
}

/** Reads the table in a report, or the data of a chart. */
export async function readFigure(
  projects: Projects,
  id: string,
  { file, sheet, chart }: Figure,
  at?: string,
): Promise<FigureData> {
  const { version, updatedAt } = versionFor(projects, id, file, at);
  const { bytes } = projects.readBytes(id, file, version);
  const table = isSpreadsheet(file)
    ? await readSheet(bytes, sheet, chart !== undefined)
    : { rows: await rowsOf(bytes, nameOf(file)) };
  // Empty lines would count as rows.
  return { ...table, rows: table.rows.filter((cells) => cells.some(Boolean)), updatedAt };
}

/** What a model has to know after it has saved a file: what a report can't draw, or which reports draw the file */
export async function noteFigures(projects: Projects, id: string, file: string): Promise<string[]> {
  if (!showsFigures(file)) return noteReports(projects, id, file);
  return tryFigures(projects, id, figuresIn(projects.read(id, file) ?? "", file));
}

/** Says of each figure that can't be drawn why. */
export async function tryFigures(projects: Projects, id: string, figures: Figure[]): Promise<string[]> {
  const problems = figures.map(async (figure) => {
    try {
      if (isDiagram(figure.file)) {
        // Whoever has saved it has heard what is wrong in it.
        readDrawn(projects, id, figure.file);
        return [];
      }
      const data = await readFigure(projects, id, figure);
      if (figure.chart) await defineGraph(toGraph(data, figure.chart));
      return [];
    } catch (error) {
      return [`${nameOf(figure.file)} can't be shown: ${(error as Error).message}`];
    }
  });
  return (await Promise.all(problems)).flat();
}

/** Which reports show a file */
export function noteReports(projects: Projects, id: string, file: string): string[] {
  const reports = projects
    .files(id)
    .filter((each) => showsFigures(each.file))
    .filter((each) => figuresIn(projects.read(id, each.file) ?? "", each.file).some((figure) => figure.file === file));
  return reports.map((each) => `${each.file} shows it. Check that its text still holds`);
}

/** Notes for a model, but not more than it can use */
export function listSome(notes: string[]): string[] {
  const more = notes.length - MAX_LISTED;
  return more > 0 ? [...notes.slice(0, MAX_LISTED), `And ${more} more`] : notes;
}
