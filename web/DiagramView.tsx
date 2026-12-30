import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { fontSizes } from "../shared/appearance.ts";
import {
  changeLook,
  colourings,
  diagramUses,
  directions,
  lookOf,
  readDiagram,
  textSizes,
  type ChosenLook,
  type LookChange,
} from "../shared/diagram.ts";
import { useAppearance, type Appearance } from "./appearance.ts";
import { layOut, SMALLEST, STACK, type Layout, type Measure, type PlacedPart, type Point } from "./diagramLayout.ts";
import { FigureContext } from "./figures.ts";
import { useTexts } from "./language.ts";
import { PartChart } from "./PartChart.tsx";
import { usePartCharts } from "./partCharts.ts";

type Props = {
  text: string;
  /** For the picture of it */
  title: string;
  /** What the user has chosen for it earlier */
  look?: ChosenLook;
  /** Keeps what they choose, and ends when `look` has it. Not set if it can't be kept */
  onLook?: (change: LookChange) => Promise<void>;
};

const MAX_PROBLEMS = 5;
/** Around the drawing, so that thick lines at its edge aren't cut */
const EDGE = 6;
/** The room that everything has until the page knows it */
const USUAL_ROOM = 800;
/** Colours for the stages. After the last one, the first one comes again */
const HUES = 4;

/** A diagram, drawn as the user wants to see it, with what they can choose above it */
export default function DiagramView({ text, title, look: known, onLook }: Props) {
  const texts = useTexts().project.diagram;
  const appearance = useAppearance();
  /** What the user has chosen here, until it is kept. Then it can also change elsewhere, such as by talk. */
  const [unkept, setUnkept] = useState<ChosenLook | null>(null);
  const newest = useRef<ChosenLook>(null);
  const chosen = unkept ?? known;
  // Outside of the project's files, nobody knows which file a chart is of.
  const hasCharts = useContext(FigureContext) !== null;
  const wanted = lookOf(chosen);
  const look = { ...wanted, charts: wanted.charts && hasCharts };
  const { diagram, problems } = useMemo(() => readDiagram(text), [text]);
  const parts = diagram.stages.flatMap(({ parts }) => parts);
  const { charts, failures } = usePartCharts(parts.flatMap(({ chart }) => chart ?? []));
  const { frame, room } = useRoom();
  const measure = useMeasure(appearance);
  const zoom = appearance.fontSize / fontSizes.usual;
  const layout = useMemo(
    () => (parts.length > 0 ? layOut(diagram, look, measure, room / zoom - 2 * EDGE) : null),
    [diagram, JSON.stringify(look), measure, room, zoom],
  );

  async function change(change: LookChange) {
    const next = changeLook(chosen, change);
    newest.current = next;
    setUnkept(next);
    if (!onLook) return;
    await onLook(change);
    // They may have chosen something else meanwhile.
    if (newest.current === next) setUnkept(null);
  }

  const hidden = [
    ...(parts.length === 0 ? [texts.empty] : []),
    ...problems.map(({ line, reason, detail = "", text }) => texts.leftOut(line, texts.reasons[reason](detail), text)),
    ...failures,
  ];
  /** What none of the parts has needs no choice. */
  const kinds = (["notes", "tech", "charts"] as const).filter((kind) =>
    parts.some(({ note, tech, chart }) => ({ notes: note, tech, charts: hasCharts && chart })[kind]),
  );

  return (
    <>
      <div className="diagram-choices">
        <div className="tabs" role="group" aria-label={texts.use}>
          {diagramUses.map((use) => (
            <button key={use} type="button" aria-pressed={use === (chosen?.use ?? "work")} onClick={() => void change({ use })}>
              {texts.uses[use]}
            </button>
          ))}
        </div>
        {kinds.map((kind) => (
          <label key={kind} className="check">
            <input type="checkbox" checked={look[kind]} onChange={({ target }) => void change({ [kind]: target.checked })} />
            {texts.kinds[kind]}
          </label>
        ))}
        <Choice label={texts.colours} names={texts.colourings} all={colourings} value={look.colours} onChange={(colours) => void change({ colours })} />
        <Choice label={texts.direction} names={texts.directions} all={directions} value={look.direction} onChange={(direction) => void change({ direction })} />
        <Choice label={texts.size} names={texts.sizes} all={textSizes} value={look.size} onChange={(size) => void change({ size })} />
      </div>
      <div className="diagram-frame" ref={frame}>
        {layout && (
          <div className="diagram" data-colours={look.colours} data-title={title}>
            <Drawing layout={layout} title={title} zoom={zoom} room={room}>
              {layout.parts.map((placed) => (
                <Part key={placed.part.id} placed={placed}>
                  {placed.chart && charts.has(placed.part.chart!) && (
                    <PartChart definition={charts.get(placed.part.chart!)!} box={placed.chart} measure={measure} />
                  )}
                </Part>
              ))}
            </Drawing>
          </div>
        )}
      </div>
      {hidden.length > 0 && (
        <ul className="notice">
          {hidden.slice(0, MAX_PROBLEMS).map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
          {hidden.length > MAX_PROBLEMS && <li>{texts.more(hidden.length - MAX_PROBLEMS)}</li>}
        </ul>
      )}
    </>
  );
}

type ChoiceProps<T extends string> = {
  label: string;
  names: Record<T, string>;
  all: readonly T[];
  value: T;
  onChange: (value: T) => void;
};

function Choice<T extends string>({ label, names, all, value, onChange }: ChoiceProps<T>) {
  return (
    <select aria-label={label} value={value} onChange={({ target }) => onChange(target.value as T)}>
      {all.map((each) => (
        <option key={each} value={each}>
          {names[each]}
        </option>
      ))}
    </select>
  );
}

type DrawingProps = { layout: Layout; title: string; zoom: number; room: number; children: ReactNode };

function Drawing({ layout, title, zoom, room, children }: DrawingProps) {
  const [width, height] = [layout.width + 2 * EDGE, layout.height + 2 * EDGE];
  // Smaller than this, nobody could read it. Then the frame scrolls.
  const shown = Math.max(width * zoom * SMALLEST, Math.min(width * zoom, room));
  const lines = layout.arrows.flatMap(({ lines }) => lines);
  return (
    <svg
      viewBox={`${-EDGE} ${-EDGE} ${width} ${height}`}
      width={shown}
      height={(shown * height) / width}
      role="group"
      aria-label={title}
    >
      {layout.stages.map(({ label, band }, index) => (
        <g key={index}>
          <path data-kind="band" d={toPath(band)} />
          <text data-kind="stage" x={label.x} y={label.y} fontSize={label.size}>
            {label.text}
          </text>
        </g>
      ))}
      {/* The main way lies above the others. */}
      {lines
        .toSorted((a, b) => Number(a.isMain) - Number(b.isMain))
        .map(({ points, isMain }, index) => (
          <Arrow key={index} points={points} isMain={isMain} />
        ))}
      {layout.arrows.map(
        ({ arrow, label }, index) =>
          label && (
            <text key={index} data-kind="says" x={label.x} y={label.y + label.size} fontSize={label.size}>
              {arrow.says}
            </text>
          ),
      )}
      {children}
    </svg>
  );
}

function Arrow({ points, isMain }: { points: Point[]; isMain: boolean }) {
  const long = isMain ? 11 : 8;
  const [before, end] = points.slice(-2) as [Point, Point];
  const [x, y] = [Math.sign(Math.round(end.x - before.x)), Math.sign(Math.round(end.y - before.y))];
  const neck = { x: end.x - x * long, y: end.y - y * long };
  const half = long * 0.42;
  return (
    <g className={isMain ? "main" : undefined}>
      {/* A thick line would stand out beside the tip. */}
      <path data-kind="line" d={toPath([...points.slice(0, -1), { x: neck.x + x, y: neck.y + y }])} />
      <path
        data-kind="tip"
        d={`${toPath([end, { x: neck.x - y * half, y: neck.y + x * half }, { x: neck.x + y * half, y: neck.y - x * half }])}Z`}
      />
    </g>
  );
}

const toPath = (points: Point[]) => `M${points.map(({ x, y }) => `${x} ${y}`).join("L")}`;

function Part({ placed, children }: { placed: PlacedPart; children: ReactNode }) {
  const { part, outside, stage, isMain, lines, many, x, y, width, height } = placed;
  const box = { x, y, width, height };
  const name = [outside && "outside", isMain && "main", `hue-${stage % HUES}`].filter(Boolean).join(" ");
  return (
    <g className={name}>
      {many && <rect data-kind="box" {...box} x={x + STACK} y={y - STACK} />}
      <rect data-kind="box" {...box} />
      {lines.map((line, index) => (
        <text key={index} data-kind={line.kind} x={line.x} y={line.y} fontSize={line.size}>
          {line.text}
        </text>
      ))}
      {many && (
        <text data-kind="many" x={many.x} y={many.y} fontSize={many.size}>{`×${part.many}`}</text>
      )}
      {children}
    </g>
  );
}

/** How wide the frame of the diagram is */
function useRoom() {
  const frame = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(USUAL_ROOM);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setRoom(entry!.contentRect.width));
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);

  return { frame, room };
}

/** Measures texts in the fonts of the page. They are fetched when they are first drawn, so it starts again then. */
function useMeasure({ font, codeFont }: Appearance): Measure {
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    const again = () => setLoads((loads) => loads + 1);
    document.fonts.addEventListener("loadingdone", again);
    return () => document.fonts.removeEventListener("loadingdone", again);
  }, []);

  return useMemo(() => {
    const pen = document.createElement("canvas").getContext("2d")!;
    return (text, size, kind) => {
      const weight = kind === "name" || kind === "stage" ? 600 : 400;
      pen.font = `${weight} ${size}px ${kind === "tech" ? codeFont : font}`;
      return pen.measureText(text).width;
    };
  }, [font, codeFont, loads]);
}
