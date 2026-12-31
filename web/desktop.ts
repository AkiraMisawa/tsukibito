import { useEffect, useState, type RefObject } from "react";

type Bounds = { x: number; y: number; width: number; height: number };

declare global {
  interface Window {
    /** What desktop/preload.cjs offers. Missing in the browser */
    desktop?: {
      show: () => void;
      focus: () => void;
      place: (id: string, bounds: Bounds | null) => void;
      still: (id: string) => Promise<string | null>;
      toPdf: () => Promise<Uint8Array<ArrayBuffer>>;
      pathOf: (file: File) => string;
    };
  }
}

/**
 * Keeps a page that the desktop app draws where this element is, above everything else in the window.
 * Something that opens over it, such as a menu, would be behind it. Meanwhile the page is hidden, and
 * this returns a picture of it to show instead.
 */
export function useNativePage(id: string | null, element: RefObject<HTMLElement | null>): string | null {
  const [still, setStill] = useState<string | null>(null);

  useEffect(() => {
    const { desktop } = window;
    if (!id || !desktop) return;
    /** Where the page is now. null while it is hidden */
    let placed: string | null = null;
    let isCovered = false;
    let frame = 0;

    async function cover() {
      const picture = await desktop!.still(id!);
      if (!isCovered) return;
      setStill(picture);
      // The picture is drawn first, so that nothing flickers.
      requestAnimationFrame(() => requestAnimationFrame(() => isCovered && hide()));
    }

    function hide() {
      placed = null;
      desktop!.place(id!, null);
    }

    function look() {
      frame = requestAnimationFrame(look);
      const bounds = element.current!.getBoundingClientRect();
      const wasCovered = isCovered;
      isCovered = isBehind(element.current!, bounds);
      if (isCovered) {
        if (!wasCovered) void cover();
        return;
      }
      const { x, y, width, height } = bounds;
      const place = JSON.stringify([x, y, width, height]);
      if (place !== placed) desktop!.place(id!, { x, y, width, height });
      placed = place;
      if (wasCovered) setStill(null);
    }

    look();
    return () => {
      isCovered = false;
      cancelAnimationFrame(frame);
      hide();
      setStill(null);
    };
  }, [id]);

  return still;
}

/** Whether something is above an element, or it isn't to be seen at all */
function isBehind(element: Element, { left, top, right, bottom }: DOMRect): boolean {
  if (right - left < 1 || bottom - top < 1) return true;
  const above = [...document.querySelectorAll(":popover-open, dialog[open]")].some((one) => {
    const other = one.getBoundingClientRect();
    return other.left < right && other.right > left && other.top < bottom && other.bottom > top;
  });
  const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
  return above || !element.contains(hit);
}
