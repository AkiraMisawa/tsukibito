import type { ExpertRequest } from "../shared/chat.ts";

/** The face of an expert, or of the review agent */
export type Shape = number | "reviewer";

/** A shape in a box of 44 by 44, its colour, and the place of the eyes */
type Drawing = { path: string; colour: string; left: number; right: number; eyes: number };

const MANAGER: Drawing = {
  path: "M11 4h12a3 3 0 0 1 3 3v30a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM31 21h4a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V23a2 2 0 0 1 2-2z",
  colour: "var(--manager)",
  left: 13.5,
  right: 20.5,
  eyes: 15,
};

/** A magnifying glass */
const REVIEWER: Drawing = {
  path: "M19 4a15 15 0 0 1 12.3 23.6l7.3 7.3a2.6 2.6 0 0 1-3.7 3.7l-7.3-7.3A15 15 0 1 1 19 4z",
  colour: "var(--manager)",
  left: 14,
  right: 24,
  eyes: 18,
};

/** As many as `FACES` in shared/faces.ts. Their order decides who gets which, so keep it. */
const EXPERTS: Drawing[] = [
  // Hexagon
  {
    path: "M20 6.1a4 4 0 0 1 4 0l11 6.4a4 4 0 0 1 2 3.5v12a4 4 0 0 1-2 3.5l-11 6.4a4 4 0 0 1-4 0L9 31.5A4 4 0 0 1 7 28V16a4 4 0 0 1 2-3.5z",
    colour: "#7fb2dc",
    left: 17,
    right: 27,
    eyes: 21,
  },
  // Bell
  {
    path: "M4 37c7.5 0 8.5-29 18-29s10.5 29 18 29z",
    colour: "#98a2e6",
    left: 18.5,
    right: 25.5,
    eyes: 23,
  },
  // Square
  {
    path: "M10 7h24a3 3 0 0 1 3 3v24a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3V10a3 3 0 0 1 3-3z",
    colour: "#5cb8ac",
    left: 17,
    right: 27,
    eyes: 21,
  },
  // Speech bubble
  {
    path: "M22 6c9.4 0 17 6.2 17 14s-7.6 14-17 14c-1.7 0-3.3-.2-4.8-.6L8.5 38l1.7-7.5C7 27.9 5 24.2 5 20 5 12.2 12.6 6 22 6z",
    colour: "#e294ab",
    left: 17,
    right: 27,
    eyes: 20,
  },
  // Steps
  {
    path: "M7 23h7v-6a2 2 0 0 1 2-2h8V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v27a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V25a2 2 0 0 1 2-2z",
    colour: "#9cba5c",
    left: 21,
    right: 31,
    eyes: 23,
  },
  // Two rings
  {
    path: "M15.5 9a13 13 0 0 1 6.5 1.7A13 13 0 1 1 22 33.3 13 13 0 1 1 15.5 9z",
    colour: "#dda45c",
    left: 14,
    right: 30,
    eyes: 22,
  },
  // Tag
  {
    path: "M8 9h17a3 3 0 0 1 2.2 1l10 10.5a2.2 2.2 0 0 1 0 3l-10 10.5a3 3 0 0 1-2.2 1H8a3 3 0 0 1-3-3V12a3 3 0 0 1 3-3z",
    colour: "#c79bd6",
    left: 15,
    right: 25,
    eyes: 22,
  },
  // Moon
  {
    path: "M27 5.5A17 17 0 1 0 38.5 29 15 15 0 0 1 27 5.5z",
    colour: "#d9927a",
    left: 13,
    right: 22,
    eyes: 25,
  },
];

export type FaceProps = {
  /** tsukibito if not given */
  shape?: Shape;
  /** What the eyes do */
  state?: ExpertRequest["state"];
};

/** The face of an expert or of tsukibito. The name always stands beside it. */
export function Face({ shape, state = "done" }: FaceProps) {
  return (
    <svg className={`face ${state}`} viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">
      <Features shape={shape} />
    </svg>
  );
}

/** Where up to three faces stand together, as x, y and size */
const PLACES = [
  [[6, 6, 0.74]],
  [
    [1, 1, 0.56],
    [18, 18, 0.56],
  ],
  [
    [11, 0, 0.5],
    [0, 21, 0.5],
    [22, 21, 0.5],
  ],
];

/** A project looks like the experts who work on it, or like tsukibito if none is chosen for it. */
export function GroupFace({ shapes }: { shapes: Shape[] }) {
  if (shapes.length === 0) return <Face />;
  const places = PLACES[Math.min(shapes.length, PLACES.length) - 1]!;
  return (
    <svg className="face" viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">
      {places.map(([x, y, size], index) => (
        <g key={index} transform={`translate(${x} ${y}) scale(${size})`}>
          <Features shape={shapes[index]} />
        </g>
      ))}
    </svg>
  );
}

function Features({ shape }: Pick<FaceProps, "shape">) {
  const { path, colour, left, right, eyes } = drawingOf(shape);
  return (
    <>
      <path d={path} fill={colour} />
      <g className="eyes" fill={typeof shape === "number" ? "#17191c" : "#fff"}>
        <ellipse cx={left} cy={eyes} rx="2" ry="3" />
        <ellipse cx={right} cy={eyes} rx="2" ry="3" />
      </g>
    </>
  );
}

function drawingOf(shape?: Shape): Drawing {
  if (shape === undefined) return MANAGER;
  return shape === "reviewer" ? REVIEWER : EXPERTS[shape]!;
}
