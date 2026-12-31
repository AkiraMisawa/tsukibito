import type { ChartDefinition } from "@ex-grid/chart";
import { useContext, useEffect, useState } from "react";
import { toChart, toGraph } from "../shared/figures.ts";
import { defineGraph } from "../shared/graph.ts";
import type { Texts } from "../shared/locales/index.ts";
import { explain } from "../shared/problems.ts";
import { fetchFigure, toProblem, type FigurePlace } from "./api.ts";
import { FigureContext } from "./figures.ts";
import { useTexts } from "./language.ts";

type Loaded = {
  /** By their addresses */
  charts: Map<string, ChartDefinition>;
  /** Why others can't be drawn */
  failures: string[];
};

/** The charts in the parts of a diagram. Where the app shows no figures, there are none. */
export function usePartCharts(addresses: string[]): Loaded {
  const texts = useTexts();
  const shown = useContext(FigureContext);
  const [loaded, setLoaded] = useState<Loaded>({ charts: new Map(), failures: [] });

  useEffect(() => {
    if (!shown) return;
    let current = true;
    void readPartCharts(addresses, shown, texts).then((loaded) => current && setLoaded(loaded));
    return () => {
      current = false;
    };
  }, [shown?.project, shown?.file, shown?.at, shown?.stamp, addresses.join("\n")]);

  return loaded;
}

/** Reads the charts in the parts of a diagram. `place` is that of the diagram */
export async function readPartCharts(addresses: string[], place: FigurePlace, texts: Texts): Promise<Loaded> {
  const failures: string[] = [];
  const read = async (address: string): Promise<[string, ChartDefinition][]> => {
    const figure = toChart(address, place.file);
    try {
      if (!figure) throw new Error(texts.project.diagram.noTable);
      return [[address, await defineGraph(toGraph(await fetchFigure(address, place), figure.chart))]];
    } catch (error) {
      failures.push(texts.figure.failed(address, explain(texts, toProblem(error))));
      return [];
    }
  };
  const charts = await Promise.all([...new Set(addresses)].map(read));
  return { charts: new Map(charts.flat()), failures };
}
