import "@ex-grid/core/styles.css";
import "@ex-grid/chart/styles.css";
import {
  japaneseChartWords,
  type ChartDefinition,
  type ChartLabel,
  type ChartOptions,
  type SeriesVisibility,
} from "@ex-grid/chart";
import { ExChart } from "@ex-grid/chart-react";
import { useEffect, useRef, useState } from "react";
import { defineGraph, type Graph } from "../shared/graph.ts";
import type { Language } from "../shared/locales/index.ts";
import { useLanguage, useTexts } from "./language.ts";

const HEIGHT_PX = 320;
const NO_LEGEND = { position: "none" } as const;
/** ExChart brings its own translations. Languages without one get English */
const WORDS: Partial<Record<Language, ChartLabel>> = { ja: japaneseChartWords };

type Props = { title: string; graph: Graph };

/** A graph that the agent drew */
export default function GraphView({ title, graph }: Props) {
  const texts = useTexts().graph;
  const language = useLanguage();
  const readAt = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });
  const frame = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  const [definition, setDefinition] = useState<ChartDefinition | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // The user changes these in the graph itself.
  const [hiddenSeries, setHiddenSeries] = useState<ReadonlySet<string>>(new Set());
  const [range, setRange] = useState<ChartOptions["range"]>(null);
  const [scale, setScale] = useState<ChartOptions["scale"]>();

  useEffect(() => {
    defineGraph(graph, texts.marks).then(setDefinition, (error: Error) =>
      setFailure(error.message),
    );
  }, [graph, texts]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);

  function onSeriesVisibilityChanged({ key, hidden }: SeriesVisibility) {
    const others = [...hiddenSeries].filter((other) => other !== key);
    setHiddenSeries(new Set(hidden ? [...others, key] : others));
  }

  return (
    <figure className="graph" ref={frame}>
      <figcaption>{failure ? texts.failed(title, failure) : title}</figcaption>
      {definition && width > 0 && (
        <ExChart
          definition={definition}
          title={title}
          width={width}
          height={HEIGHT_PX}
          label={WORDS[language]}
          legend={definition.series.length > 1 ? undefined : NO_LEGEND}
          hiddenSeries={hiddenSeries}
          onSeriesVisibilityChanged={onSeriesVisibilityChanged}
          range={range}
          onRangeChanged={setRange}
          scale={scale}
          onScaleChanged={setScale}
        />
      )}
      <p className="dim small">
        {graph.url ? (
          <>
            {texts.source}{" "}
            <a href={graph.url} target="_blank" rel="noreferrer">
              {URL.parse(graph.url)?.hostname}
            </a>
            {graph.readAt && texts.readAt(readAt.format(new Date(graph.readAt)))}
          </>
        ) : (
          texts.writtenByAi
        )}
      </p>
    </figure>
  );
}
