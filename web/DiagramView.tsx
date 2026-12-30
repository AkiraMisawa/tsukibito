import { useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type SVGProps } from "react";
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
  type DiagramArrow,
  type DiagramPart,
  type DiagramStage,
  type LookChange,
} from "../shared/diagram.ts";
import { useAppearance, type Appearance } from "./appearance.ts";
import {
  layOut,
  SMALLEST,
  STACK,
  takenBy,
  type Box,
  type Layout,
  type Measure,
  type PlacedPart,
  type PlacedText,
  type Point,
} from "./diagramLayout.ts";
import { FigureContext } from "./figures.ts";
import { useTexts } from "./language.ts";
import { PartChart } from "./PartChart.tsx";
import { usePartCharts } from "./partCharts.ts";
import { useFrame } from "./useFrame.ts";

/** A part, an arrow or a stage: its line in the text, and what the user calls it */
export type Thing = { text: string; name: string };

/** What the user says something about */
export type Pointing = {
  /** The lines of what they have pointed at so far */
  lines: string[];
  /** `goesOn` is whether they are likely to write next */
  add: (things: Thing[], goesOn: boolean) => void;
  takeOut: (line: string) => void;
};

type Props = {
  text: string;
  /** For the picture of it */
  title: string;
  /** What the user has chosen for it earlier */
  look?: ChosenLook;
  /** Keeps what they choose, and ends when `look` has it. Not set if it can't be kept */
  onLook?: (change: LookChange) => Promise<void>;
  /** Not set where they can't say anything about it */
  pointing?: Pointing;
};

const MAX_PROBLEMS = 5;
/** Around the drawing, so that thick lines at its edge aren't cut */
const EDGE = 6;
/** The room that everything has until the page knows it */
const USUAL_ROOM = 800;
/** Colours for the stages. After the last one, the first one comes again */
const HUES = 4;

/** A diagram, drawn as the user wants to see it, with what they can choose above it */
export default function DiagramView({ text, title, look: known, onLook, pointing }: Props) {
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

  const lines = text.split(/\r?\n/);
  const names = new Map(parts.map(({ id, name }) => [id, name]));
  const nameIt = (ids: string[]) => ids.map((id) => names.get(id)!).join(", ");
  const lineOf = ({ line }: { line: number }) => lines[line - 1]!.trim();
  const toThing = (thing: Pointable): Thing => ({
    text: lineOf(thing),
    name: "says" in thing ? thing.says || `${nameIt(thing.from)} → ${nameIt(thing.to)}` : thing.name,
  });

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
            <Drawing
              layout={layout}
              title={title}
              zoom={zoom}
              room={room}
              isPointed={(thing) => pointing?.lines.includes(lineOf(thing)) ?? false}
              onPoint={
                pointing &&
                ((things, goesOn) => {
                  const [first, ...others] = things.map(toThing);
                  if (others.length === 0 && pointing.lines.includes(first!.text)) pointing.takeOut(first!.text);
                  else pointing.add([first!, ...others], goesOn);
                })
              }
              nameOf={(thing) => ("parts" in thing ? texts.stage(thing.name) : toThing(thing).name)}
            >
              {({ chart, part }) =>
                chart && charts.has(part.chart!) && <PartChart definition={charts.get(part.chart!)!} box={chart} measure={measure} />
              }
            </Drawing>
          </div>
        )}
      </div>
      {layout && pointing && (
        <p className="diagram-hint dim small">
          {texts.press} <span>{texts.pull}</span>
        </p>
      )}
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

type Pointable = DiagramPart | DiagramArrow | DiagramStage;

type Button = SVGProps<SVGGElement> & { "data-pointed"?: true };

type DrawingProps = {
  layout: Layout;
  title: string;
  zoom: number;
  room: number;
  isPointed: (thing: Pointable) => boolean;
  /** Points at something, or no longer if that was all and the user has done so before */
  onPoint?: (things: Pointable[], goesOn: boolean) => void;
  nameOf: (thing: Pointable) => string;
  /** What a part has besides its texts */
  children: (placed: PlacedPart) => ReactNode;
};

function Drawing({ layout, title, zoom, room, isPointed, onPoint, nameOf, children }: DrawingProps) {
  const thingsIn = (frame: Box) => {
    const { parts, arrows } = takenBy(frame, layout);
    return [...parts.map(({ part }) => part), ...arrows.map(({ arrow }) => arrow)];
  };
  const take = (frame: Box) => {
    const things = thingsIn(frame).filter((thing) => !isPointed(thing));
    if (things.length > 0) onPoint!(things, true);
  };
  const { drawing, frame, onPointerDown, wasPulled } = useFrame(onPoint ? take : null);
  const caught = frame ? thingsIn(frame) : [];
  const [width, height] = [layout.width + 2 * EDGE, layout.height + 2 * EDGE];
  // Smaller than this, nobody could read it. Then the frame scrolls.
  const shown = Math.max(width * zoom * SMALLEST, Math.min(width * zoom, room));

  /** What makes something of the diagram a button. `isNamed` is false for what only repeats another one */
  function toButton(thing: Pointable, isNamed = true): Button {
    const mark = { "data-pointed": isPointed(thing) || caught.includes(thing as DiagramPart) || undefined };
    if (!onPoint) return mark;
    const onClick = () => !wasPulled() && onPoint([thing], true);
    if (!isNamed) return { ...mark, onClick };
    return {
      ...mark,
      onClick,
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        // With the keys, they go on to the next one from here.
        onPoint([thing], false);
      },
      role: "button",
      tabIndex: 0,
      "aria-pressed": isPointed(thing),
      "aria-label": nameOf(thing),
    };
  }

  const lines = layout.arrows.flatMap(({ arrow, label, lines }) =>
    lines.map((line, index) => ({ ...line, button: toButton(arrow, !label && index === 0) })),
  );
  return (
    <svg
      ref={drawing}
      viewBox={`${-EDGE} ${-EDGE} ${width} ${height}`}
      width={shown}
      height={(shown * height) / width}
      role="group"
      aria-label={title}
      data-pointable={onPoint && ""}
      onPointerDown={onPointerDown}
    >
      {layout.stages.map(({ stage, label, band }, index) => (
        <g key={index} {...toButton(stage)}>
          <rect data-kind="reach" {...around(label, band)} />
          <path data-kind="band" d={toPath(band)} />
          <text data-kind="stage" x={label.x} y={label.y} fontSize={label.size}>
            {label.text}
          </text>
        </g>
      ))}
      {/* The main way lies above the others. */}
      {lines
        .toSorted((a, b) => Number(a.isMain) - Number(b.isMain))
        .map(({ points, isMain, button }, index) => (
          <Arrow key={index} points={points} isMain={isMain} button={button} />
        ))}
      {layout.arrows.map(
        ({ arrow, label }, index) =>
          label && (
            <g key={index} {...toButton(arrow)}>
              <rect data-kind="reach" x={label.x} y={label.y} width={label.width} height={label.height} />
              <text data-kind="says" x={label.x} y={label.y + label.size} fontSize={label.size}>
                {arrow.says}
              </text>
            </g>
          ),
      )}
      {layout.parts.map((placed) => (
        <Part key={placed.part.id} placed={placed} button={toButton(placed.part)}>
          {children(placed)}
        </Part>
      ))}
      {frame && <rect data-kind="frame" {...frame} />}
    </svg>
  );
}

/** The place of the name of a stage and of the line at its parts */
function around({ x, y, size }: PlacedText, [start, end]: [Point, Point]): Box {
  const [left, top] = [Math.min(x, start.x), Math.min(y - size, start.y)];
  return { x: left, y: top, width: end.x - left + 3, height: end.y - top + 3 };
}

type ArrowProps = { points: Point[]; isMain: boolean; button: Button };

function Arrow({ points, isMain, button }: ArrowProps) {
  const long = isMain ? 11 : 8;
  const [before, end] = points.slice(-2) as [Point, Point];
  const [x, y] = [Math.sign(Math.round(end.x - before.x)), Math.sign(Math.round(end.y - before.y))];
  const neck = { x: end.x - x * long, y: end.y - y * long };
  const half = long * 0.42;
  return (
    <g className={isMain ? "main" : undefined} {...button}>
      {/* A thick line would stand out beside the tip. */}
      <path data-kind="line" d={toPath([...points.slice(0, -1), { x: neck.x + x, y: neck.y + y }])} />
      <path
        data-kind="tip"
        d={`${toPath([end, { x: neck.x - y * half, y: neck.y + x * half }, { x: neck.x + y * half, y: neck.y - x * half }])}Z`}
      />
      {/* A line is too thin to press. */}
      <path data-kind="reach" d={toPath(points)} />
    </g>
  );
}

const toPath = (points: Point[]) => `M${points.map(({ x, y }) => `${x} ${y}`).join("L")}`;

function Part({ placed, button, children }: { placed: PlacedPart; button: Button; children: ReactNode }) {
  const { part, outside, stage, isMain, lines, many, x, y, width, height } = placed;
  const box = { x, y, width, height };
  const name = [outside && "outside", isMain && "main", `hue-${stage % HUES}`].filter(Boolean).join(" ");
  return (
    <g className={name} {...button}>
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
