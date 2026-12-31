import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type SVGProps } from "react";
import type { ChartDefinition } from "@ex-grid/chart";
import { fontSizes } from "../shared/appearance.ts";
import type { Diagram, DiagramArrow, DiagramLook, DiagramPart, DiagramStage } from "../shared/diagram.ts";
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
  type TextKind,
} from "./diagramLayout.ts";
import { PartChart } from "./PartChart.tsx";
import { useFrame } from "./useFrame.ts";

/** Around the drawing, so that thick lines at its edge aren't cut */
export const EDGE = 6;
/** The room that everything has until the page knows it */
const USUAL_ROOM = 800;
/** Colours for the stages. After the last one, the first one comes again */
const HUES = 4;

export type Pointable = DiagramPart | DiagramArrow | DiagramStage;

/** What the user can do with what is drawn */
export type Pointer = {
  isPointed: (thing: Pointable) => boolean;
  /** Points at something, or no longer if that was all and the user has done so before */
  onPoint: (things: Pointable[], goesOn: boolean) => void;
  nameOf: (thing: Pointable) => string;
};

type Props = {
  /** Has at least one part */
  diagram: Diagram;
  look: DiagramLook;
  title: string;
  /** What is in its parts, by their addresses */
  charts: Map<string, ChartDefinition>;
  /** Whether a picture of it has the title. Not if that stands around it already */
  isTitled?: boolean;
  /** In pixels. It is never wider than this, however much room there is */
  widest?: number;
  pointer?: Pointer;
};

/** The diagram itself, as wide as the page has room for it */
export function DrawnDiagram({ widest = Infinity, ...props }: Props) {
  const appearance = useAppearance();
  const { frame, room } = useRoom();
  const measure = useMeasure(appearance);
  return (
    <div className="diagram-frame" ref={frame}>
      <DiagramIn {...props} room={Math.min(room, widest)} zoom={appearance.fontSize / fontSizes.usual} measure={measure} />
    </div>
  );
}

type SizedProps = Omit<Props, "widest"> & {
  /** In pixels */
  room: number;
  zoom: number;
  measure: Measure;
};

/** The diagram in a room whose width is known */
export function DiagramIn({ diagram, look, title, charts, isTitled, room, zoom, measure, pointer }: SizedProps) {
  const layout = useMemo(
    () => layOut(diagram, look, measure, room / zoom - 2 * EDGE),
    [diagram, JSON.stringify(look), measure, room, zoom],
  );
  return (
    <div className="diagram" data-colours={look.colours} data-title={isTitled ? title : undefined}>
      <Drawing layout={layout} title={title} zoom={zoom} room={room} pointer={pointer}>
        {({ chart, part }) =>
          chart && charts.has(part.chart!) && <PartChart definition={charts.get(part.chart!)!} box={chart} measure={measure} />
        }
      </Drawing>
    </div>
  );
}

type Button = SVGProps<SVGGElement> & { "data-pointed"?: true };

type DrawingProps = {
  layout: Layout;
  title: string;
  zoom: number;
  room: number;
  pointer?: Pointer;
  /** What a part has besides its texts */
  children: (placed: PlacedPart) => ReactNode;
};

function Drawing({ layout, title, zoom, room, pointer, children }: DrawingProps) {
  const isPointed = (thing: Pointable) => pointer?.isPointed(thing) ?? false;

  const thingsIn = (frame: Box) => {
    const { parts, arrows } = takenBy(frame, layout);
    return [...parts.map(({ part }) => part), ...arrows.map(({ arrow }) => arrow)];
  };
  const take = (frame: Box) => {
    const things = thingsIn(frame).filter((thing) => !isPointed(thing));
    if (things.length > 0) pointer!.onPoint(things, true);
  };
  const { drawing, frame, onPointerDown, wasPulled } = useFrame(pointer ? take : null);
  const caught = frame ? thingsIn(frame) : [];
  const [width, height] = [layout.width + 2 * EDGE, layout.height + 2 * EDGE];
  // Smaller than this, nobody could read it. Then the frame scrolls.
  const shown = Math.max(width * zoom * SMALLEST, Math.min(width * zoom, room));

  /** What makes something of the diagram a button. `isNamed` is false for what only repeats another one */
  function toButton(thing: Pointable, isNamed = true): Button {
    const mark = { "data-pointed": isPointed(thing) || caught.includes(thing as DiagramPart) || undefined };
    if (!pointer) return mark;
    const onClick = () => !wasPulled() && pointer.onPoint([thing], true);
    if (!isNamed) return { ...mark, onClick };
    return {
      ...mark,
      onClick,
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        // With the keys, they go on to the next one from here.
        pointer.onPoint([thing], false);
      },
      role: "button",
      tabIndex: 0,
      "aria-pressed": isPointed(thing),
      "aria-label": pointer.nameOf(thing),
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
      data-pointable={pointer && ""}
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
function useMeasure(appearance: Appearance): Measure {
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    const again = () => setLoads((loads) => loads + 1);
    document.fonts.addEventListener("loadingdone", again);
    return () => document.fonts.removeEventListener("loadingdone", again);
  }, []);

  return useMemo(() => measureWith(appearance), [appearance.font, appearance.codeFont, loads]);
}

export function measureWith(appearance: Appearance): Measure {
  const pen = document.createElement("canvas").getContext("2d")!;
  return (text, size, kind) => {
    pen.font = fontOf(appearance, kind, size);
    return pen.measureText(text).width;
  };
}

/** As CSS writes it */
export function fontOf({ font, codeFont }: Appearance, kind: TextKind, size: number): string {
  const weight = kind === "name" || kind === "stage" ? 600 : 400;
  return `${weight} ${size}px ${kind === "tech" ? codeFont : font}`;
}
