import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Box, Point } from "./diagramLayout.ts";

/** How far the mouse moves in pixels until it is no longer a press */
const PRESS = 5;

/**
 * Lets the user pull a frame with the mouse over a drawing. On a touch screen, that would scroll.
 * `onTake` gets the frame in the units of the drawing. null if it can't be pulled
 */
export function useFrame(onTake: ((frame: Box) => void) | null) {
  const drawing = useRef<SVGSVGElement>(null);
  const [frame, setFrame] = useState<Box | null>(null);
  /** A pulled frame ends with a click on whatever is there, too. */
  const isPulled = useRef(false);
  const pulling = useRef<AbortController>(null);
  useEffect(() => () => pulling.current?.abort(), []);

  function onPointerDown(event: PointerEvent) {
    isPulled.current = false;
    if (!onTake || event.pointerType !== "mouse" || event.button !== 0) return;
    const from = toDrawing(drawing.current!, event);
    let pulled: Box | null = null;
    const end = new AbortController();
    pulling.current = end;
    end.signal.addEventListener("abort", () => setFrame(null));
    // A quick mouse soon leaves the drawing, and the pane.
    const options = { signal: end.signal, capture: true };
    document.addEventListener(
      "pointermove",
      (move) => {
        // The button was let go outside of the window.
        if (move.buttons === 0) return end.abort();
        if (!pulled && Math.hypot(move.clientX - event.clientX, move.clientY - event.clientY) < PRESS) return;
        isPulled.current = true;
        pulled = between(from, toDrawing(drawing.current!, move));
        setFrame(pulled);
      },
      options,
    );
    document.addEventListener(
      "pointerup",
      () => {
        if (pulled) onTake(pulled);
        end.abort();
      },
      options,
    );
    document.addEventListener(
      "keydown",
      (key) => {
        if (key.key !== "Escape" || !pulled) return;
        // It would also close what is open.
        key.preventDefault();
        end.abort();
      },
      options,
    );
  }

  return { drawing, frame, onPointerDown, wasPulled: () => isPulled.current };
}

/** Where the mouse is in the units of a drawing, or at its edge */
function toDrawing(drawing: SVGSVGElement, { clientX, clientY }: { clientX: number; clientY: number }): Point {
  const { x, y } = new DOMPoint(clientX, clientY).matrixTransform(drawing.getScreenCTM()!.inverse());
  const all = drawing.viewBox.baseVal;
  const within = (value: number, start: number, length: number) => Math.max(start, Math.min(value, start + length));
  return { x: within(x, all.x, all.width), y: within(y, all.y, all.height) };
}

const between = (a: Point, b: Point): Box => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});
