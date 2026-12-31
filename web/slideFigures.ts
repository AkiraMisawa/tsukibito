// Reads what slides show from other files of their project.
import type { ChartDefinition } from "@ex-grid/chart";
import { useContext, useEffect, useState } from "react";
import { isDiagram, lookOf, readDiagram, type Diagram, type DiagramLook, type Looks } from "../shared/diagram.ts";
import { toFigure, toGraph } from "../shared/figures.ts";
import { defineGraph } from "../shared/graph.ts";
import { locales, type Language } from "../shared/locales/index.ts";
import { explain } from "../shared/problems.ts";
import { addressesOn, type Tables } from "../shared/slidePlaces.ts";
import type { Slide } from "../shared/slides.ts";
import { fetchDrawn, fetchFigure, toProblem, type FigurePlace } from "./api.ts";
import { lookInReport } from "./DiagramView.tsx";
import { FigureContext } from "./figures.ts";
import { useLanguage } from "./language.ts";
import { useLooks } from "./looks.ts";
import { readPartCharts } from "./partCharts.ts";

export type SlideFigure =
  | { kind: "none"; reason: string }
  | ({ file: string; updatedAt: string } & (
      | { kind: "table"; rows: string[][] }
      | { kind: "chart"; definition: ChartDefinition }
      | { kind: "diagram"; diagram: Diagram; look: DiagramLook; charts: Map<string, ChartDefinition> }
    ));

/** By their addresses */
export type SlideFigures = ReadonlyMap<string, SlideFigure>;

type Seen = { language: Language; looks: Looks };

export async function readSlideFigures(addresses: string[], place: FigurePlace, { language, looks }: Seen): Promise<SlideFigures> {
  const texts = locales[language];

  async function read(address: string): Promise<SlideFigure> {
    const figure = toFigure(address, place.file);
    if (!figure) return { kind: "none", reason: texts.project.slides.noFigure };
    const { file, chart } = figure;
    if (!isDiagram(file)) {
      const data = await fetchFigure(address, place);
      const about = { file, updatedAt: data.updatedAt };
      if (!chart) return { ...about, kind: "table", rows: data.rows };
      return { ...about, kind: "chart", definition: await defineGraph(toGraph(data, chart)) };
    }
    const { text, look: chosen, updatedAt } = await fetchDrawn(address, place);
    const { diagram } = readDiagram(text);
    const parts = diagram.stages.flatMap(({ parts }) => parts);
    if (parts.length === 0) return { kind: "none", reason: texts.project.diagram.empty };
    const look = lookOf(lookInReport(chosen), looks);
    const { charts } = await readPartCharts(look.charts ? parts.flatMap(({ chart }) => chart ?? []) : [], { ...place, file }, texts);
    return { file, updatedAt, kind: "diagram", diagram, look, charts };
  }

  const found = addresses.map(async (address): Promise<[string, SlideFigure]> => {
    try {
      return [address, await read(address)];
    } catch (error) {
      return [address, { kind: "none", reason: explain(texts, toProblem(error)) }];
    }
  });
  return new Map(await Promise.all(found));
}

/** Reads them again whenever there may be something new. null until they are there */
export function useSlideFigures(slides: Slide[]): SlideFigures | null {
  const shown = useContext(FigureContext);
  const language = useLanguage();
  const { looks } = useLooks();
  const [figures, setFigures] = useState<SlideFigures | null>(null);
  const addresses = addressesOn(slides);

  useEffect(() => {
    if (!shown) return setFigures(new Map());
    let current = true;
    void readSlideFigures(addresses, shown, { language, looks }).then((figures) => current && setFigures(figures));
    return () => {
      current = false;
    };
  }, [shown?.project, shown?.file, shown?.at, shown?.stamp, language, looks, addresses.join("\n")]);

  return figures;
}

/** What decides how much room the tables need */
export const tablesOf = (figures: SlideFigures): Tables =>
  new Map([...figures].flatMap(([address, figure]) => (figure.kind === "table" ? [[address, figure.rows]] : [])));
