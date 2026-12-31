import { useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { isDiagram } from "../shared/diagram.ts";
import { toGraph, type Figure } from "../shared/figures.ts";
import { explain } from "../shared/problems.ts";
import { nameOf } from "../shared/projects.ts";
import { fetchDrawn, fetchFigure, toProblem, type FigurePlace } from "./api.ts";
import type { Cells } from "./copying.ts";
import { formatExactly } from "./dates.ts";
import DiagramView from "./DiagramView.tsx";
import { FigureContext } from "./figures.ts";
import { ChartView } from "./GraphView.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { projectLink } from "./place.ts";
import { toTable } from "./table.ts";
import TableGrid from "./TableGrid.tsx";

type Props = {
  title: string;
  /** What the report has for it */
  address: string;
  figure: Figure;
};

/** A table, a chart or a diagram in a report, drawn from another file of the project */
export default function FigureView(props: Props) {
  return isDiagram(props.figure.file) ? <DiagramFigure {...props} /> : <DataFigure {...props} />;
}

function DataFigure({ title, address, figure }: Props) {
  const { onSelect } = useContext(FigureContext)!;
  const { data, failure } = useFigure(fetchFigure, address);
  const table = useMemo(() => {
    const [headers = [], ...rows] = data && !figure.chart ? data.rows : [];
    return toTable(headers, rows);
  }, [data]);
  const graph = useMemo(() => (data && figure.chart ? toGraph(data, figure.chart) : null), [data]);

  if (failure) return <Failed title={title} figure={figure} reason={failure} />;
  if (!data) return null;
  const source = <Source file={figure.file} updatedAt={data.updatedAt} />;
  if (graph) {
    return (
      <ChartView title={title} graph={graph} plain>
        {source}
      </ChartView>
    );
  }
  const name = title || nameOf(figure.file);
  return (
    <Captioned title={title}>
      <TableGrid table={table} onSelect={(read) => onSelect(read && (() => under(name, read())))} />
      {source}
    </Captioned>
  );
}

function DiagramFigure({ title, address, figure }: Props) {
  const shown = useContext(FigureContext)!;
  const { data, failure } = useFigure(fetchDrawn, address);
  if (failure) return <Failed title={title} figure={figure} reason={failure} />;
  if (!data) return null;
  return (
    <Captioned title={title}>
      {/* The charts in its parts are named from where it is. */}
      <FigureContext value={{ ...shown, file: figure.file }}>
        <DiagramView text={data.text} title={title || nameOf(figure.file)} look={data.look} inReport />
      </FigureContext>
      <Source file={figure.file} updatedAt={data.updatedAt} />
    </Captioned>
  );
}

/** Reads what a figure shows, again whenever there may be something new. */
function useFigure<Data>(read: (address: string, place: FigurePlace) => Promise<Data>, address: string) {
  const texts = useTexts();
  const { project, file, at, stamp } = useContext(FigureContext)!;
  const [data, setData] = useState<Data | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    read(address, { project, file, at }).then(
      (data) => {
        if (!current) return;
        setData(data);
        setFailure(null);
      },
      (error) => current && setFailure(explain(texts, toProblem(error))),
    );
    return () => {
      current = false;
    };
  }, [project, file, address, at, stamp]);

  return { data, failure };
}

function Captioned({ title, children }: { title: string; children: ReactNode }) {
  return (
    <figure className="graph">
      {title && <figcaption>{title}</figcaption>}
      {children}
    </figure>
  );
}

function Failed({ title, figure, reason }: { title: string; figure: Figure; reason: string }) {
  return <p className="notice">{useTexts().figure.failed(title || nameOf(figure.file), reason)}</p>;
}

/** Where something is drawn from */
export function Source({ file, updatedAt }: { file: string; updatedAt: string }) {
  const texts = useTexts().figure;
  const { project } = useContext(FigureContext)!;
  return (
    <p className="dim small">
      <a href={projectLink(project, "files", file)}>{nameOf(file)}</a>
      {texts.savedAt(formatExactly(updatedAt, useLanguage()))}
    </p>
  );
}

/** Says of which table in the text the cells are. */
const under = (table: string, { text, name }: Cells): Cells => ({ text: `${table}:\n${text}`, name: `${table}: ${name}` });
