import { useContext, useEffect, useMemo, useState } from "react";
import { toGraph, type Figure, type FigureData } from "../shared/figures.ts";
import { nameOf } from "../shared/projects.ts";
import { fetchFigure, toProblem } from "./api.ts";
import type { Cells } from "./copying.ts";
import { formatMoment } from "./dates.ts";
import { FigureContext } from "./figures.ts";
import { ChartView } from "./GraphView.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { projectLink } from "./place.ts";
import { explain } from "../shared/problems.ts";
import { toTable } from "./table.ts";
import TableGrid from "./TableGrid.tsx";

type Props = {
  title: string;
  /** What the report has for it */
  address: string;
  figure: Figure;
};

/** A table or a chart in a report, drawn from another file of the project */
export default function FigureView({ title, address, figure }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.figure;
  const language = useLanguage();
  const { project, file, at, stamp, onSelect } = useContext(FigureContext)!;
  const [data, setData] = useState<FigureData | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    fetchFigure(project, file, address, at).then(
      (data) => {
        if (!current) return;
        setData(data);
        setFailure(null);
      },
      (error) => current && setFailure(explain(allTexts, toProblem(error))),
    );
    return () => {
      current = false;
    };
  }, [project, file, address, at, stamp]);

  const table = useMemo(() => {
    const [headers = [], ...rows] = data && !figure.chart ? data.rows : [];
    return toTable(headers, rows);
  }, [data]);
  const graph = useMemo(() => (data && figure.chart ? toGraph(data, figure.chart) : null), [data]);

  if (failure) return <p className="notice">{texts.failed(title || nameOf(figure.file), failure)}</p>;
  if (!data) return null;
  const source = (
    <p className="dim small">
      <a href={projectLink(project, "files", figure.file)}>{nameOf(figure.file)}</a>
      {texts.savedAt(formatMoment(data.updatedAt, language))}
    </p>
  );
  if (graph) {
    return (
      <ChartView title={title} graph={graph} plain>
        {source}
      </ChartView>
    );
  }
  const name = title || nameOf(figure.file);
  return (
    <figure className="graph">
      {title && <figcaption>{title}</figcaption>}
      <TableGrid table={table} onSelect={(read) => onSelect(read && (() => under(name, read())))} />
      {source}
    </figure>
  );
}

/** Says of which table in the text the cells are. */
const under = (table: string, { text, name }: Cells): Cells => ({ text: `${table}:\n${text}`, name: `${table}: ${name}` });
