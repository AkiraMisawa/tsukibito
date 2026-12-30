import type { ChartDefinition } from "@ex-grid/chart";
import { useContext, useEffect, useState } from "react";
import { toChart, toGraph } from "../shared/figures.ts";
import { defineGraph } from "../shared/graph.ts";
import { explain } from "../shared/problems.ts";
import { fetchFigure, toProblem } from "./api.ts";
import { FigureContext } from "./figures.ts";
import { useTexts } from "./language.ts";

type Loaded = {
  /** By their addresses */
  charts: Map<string, ChartDefinition>;
  /** Why others can't be drawn */
  failures: string[];
};

/** Reads the charts in the parts of a diagram. Where the app shows no figures, there are none. */
export function usePartCharts(addresses: string[]): Loaded {
  const allTexts = useTexts();
  const shown = useContext(FigureContext);
  const [loaded, setLoaded] = useState<Loaded>({ charts: new Map(), failures: [] });
  const wanted = [...new Set(addresses)];

  useEffect(() => {
    if (!shown) return;
    let current = true;
    const { project, file, at } = shown;
    const failures: string[] = [];
    const load = async (address: string): Promise<[string, ChartDefinition][]> => {
      const figure = toChart(address, file);
      try {
        if (!figure) throw new Error(allTexts.project.diagram.noTable);
        const data = await fetchFigure(project, file, address, at);
        return [[address, await defineGraph(toGraph(data, figure.chart))]];
      } catch (error) {
        failures.push(allTexts.figure.failed(address, explain(allTexts, toProblem(error))));
        return [];
      }
    };
    void Promise.all(wanted.map(load)).then((charts) => {
      if (current) setLoaded({ charts: new Map(charts.flat()), failures });
    });
    return () => {
      current = false;
    };
  }, [shown?.project, shown?.file, shown?.at, shown?.stamp, wanted.join("\n")]);

  return loaded;
}
