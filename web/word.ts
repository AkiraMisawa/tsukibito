import type { FigurePlace } from "./api.ts";
import type { Seen } from "./diagramPicture.tsx";
import { readMarkdown } from "../shared/markdown.ts";
import { writeReport } from "./office/report.ts";
import { plainReport } from "./office/reportParts.ts";
import { readReportTemplate } from "./office/reportTemplate.ts";
import { readFigures } from "./reportFigures.ts";
import { openTemplate } from "./templates.ts";

const TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** A text in Markdown as a file of Word */
export async function toWord(text: string, place: FigurePlace, seen: Seen): Promise<Blob> {
  const written = readMarkdown(text);
  const frame = (await openTemplate("word", readReportTemplate)) ?? plainReport();
  return new Blob([writeReport(written, await readFigures(written.content, place, seen), frame)], { type: TYPE });
}
