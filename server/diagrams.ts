import { z } from "zod";
import {
  colourings,
  diagramUses,
  directions,
  isDiagram,
  readDiagram,
  textSizes,
  type DiagramProblem,
} from "../shared/diagram.ts";
import { toChart } from "../shared/figures.ts";
import { noteReports, tryFigures } from "./figures.ts";
import type { Projects } from "./projects.ts";

const choices = {
  notes: z.boolean().optional(),
  tech: z.boolean().optional(),
  charts: z.boolean().optional(),
  colours: z.enum(colourings).optional(),
  direction: z.enum(directions).optional(),
  size: z.enum(textSizes).optional(),
};

/** What the user has just chosen for a diagram */
export const lookSchema = z.strictObject({ file: z.string().refine(isDiagram), use: z.enum(diagramUses).optional(), ...choices });

/** All that they have chosen for it */
export const chosenLookSchema = z.strictObject({
  use: z.enum(diagramUses),
  work: z.strictObject(choices).optional(),
  show: z.strictObject(choices).optional(),
});

/** Answers to a model must not grow with what it has written */
const MAX_LISTED = 10;

const REASONS: Record<DiagramProblem["reason"], (part: string) => string> = {
  unclear: () => "it is neither a part, an arrow nor a stage",
  "unknown-part": (part) => `there is no part ${part}`,
  "same-part": (part) => `there is a part ${part} already`,
  "no-stage": () => "no stage comes before it",
  "own-arrow": (part) => `it leads from ${part} to itself`,
};

/** What a model has to know after it has saved a diagram: what the app leaves out of it, and which reports show it */
export async function noteDiagram(projects: Projects, id: string, file: string): Promise<string[]> {
  const { diagram, problems } = readDiagram(projects.read(id, file) ?? "");
  const parts = diagram.stages.flatMap(({ parts }) => parts);
  const charts = parts.flatMap(({ chart }) => chart ?? []);
  const lines = problems.map(({ line, text, reason, detail = "" }) => `Line ${line} is left out, ${REASONS[reason](detail)}: ${text}`);
  const all = [
    ...(parts.length === 0 ? ["There is no part to draw"] : []),
    ...lines,
    ...charts.filter((address) => !toChart(address, file)).map((address) => `${address} is no CSV or Excel file of the project`),
    ...(await tryFigures(projects, id, charts.flatMap((address) => toChart(address, file) ?? []))),
    ...noteReports(projects, id, file),
  ];
  const more = all.length - MAX_LISTED;
  return more > 0 ? [...all.slice(0, MAX_LISTED), `And ${more} more`] : all;
}
