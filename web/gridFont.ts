import { gridCellTextMeasure, onGridFontLoaded, type GridTextOptions } from "@ex-grid/core";
import { use, useMemo } from "react";
import { useAppearance } from "./appearance.ts";

/**
 * The size and the font for a grid, once all of the font is there. A grid measures characters of many
 * languages, and a font for the web has them in many files. The grid would begin anew when they arrive,
 * maybe just when the user clicks.
 */
export function useGridFont() {
  const { font: family, fontSize: sizePx } = useAppearance();
  use(load(family));
  return useMemo(() => ({ family, sizePx }), [family, sizePx]);
}

const loading = new Map<string, Promise<void>>();
function load(family: string): Promise<void> {
  const loaded = loading.get(family) ?? loadAll(family).catch(() => {});
  loading.set(family, loaded);
  return loaded;
}

async function loadAll(family: string): Promise<void> {
  const options: GridTextOptions = { font: { family }, document };
  // It has to hear that they are there, or it keeps what it measured before.
  const stop = onGridFontLoaded(document.documentElement, options, () => {});
  // The browser loads what is measured.
  for (const bold of [false, true]) gridCellTextMeasure(options, { bold });
  await document.fonts.ready;
  stop();
}
