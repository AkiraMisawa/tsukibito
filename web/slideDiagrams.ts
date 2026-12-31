import type { Diagram, DiagramLook } from "../shared/diagram.ts";
import { EDGE } from "./DiagramDrawing.tsx";
import { layOut, type Layout, type Measure } from "./diagramLayout.ts";

/** Tried one after the other. On a slide, a diagram can be larger than in a text */
const ZOOMS = [1.3, 1.2, 1.1, 1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3];

type Fitted = { look: DiagramLook; zoom: number; layout: Layout };

/** The largest drawing for a room, in the direction in which it gets larger unless the user has chosen one */
export function fitDiagram(diagram: Diagram, look: DiagramLook, measure: Measure, room: { width: number; height: number }): Fitted {
  const directions = look.direction === "fit" ? (["right", "down"] as const) : [look.direction];
  let last: Fitted;
  for (const zoom of ZOOMS) {
    const [width, height] = [room.width / zoom - 2 * EDGE, room.height / zoom - 2 * EDGE];
    for (const direction of directions) {
      const layout = layOut(diagram, { ...look, direction }, measure, width);
      last = { look: { ...look, direction }, zoom, layout };
      if (layout.width <= width && layout.height <= height) return last;
    }
  }
  return last!;
}
