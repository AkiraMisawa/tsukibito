import { createContext, useContext, useLayoutEffect, useMemo } from "react";
import { fontSizes, toFontFamily } from "../shared/appearance.ts";
import type { ConfigFile } from "../shared/config.ts";

const FONT = '"IBM Plex Sans JP", "Yu Gothic UI", "Hiragino Sans", sans-serif';
const CODE_FONT = '"IBM Plex Mono", Consolas, monospace';

/** The fonts are lists for CSS */
export type Appearance = { fontSize: number; font: string; codeFont: string };

export const AppearanceContext = createContext<Appearance>({
  fontSize: fontSizes.usual,
  font: FONT,
  codeFont: CODE_FONT,
});

/** For what is not drawn with the style sheet, such as grids */
export const useAppearance = () => useContext(AppearanceContext);

/** Gives the page the size and the fonts of the settings. The style sheet has no others. */
export function useChosenAppearance(chosen: ConfigFile["appearance"] = {}): Appearance {
  const { fontSize = fontSizes.usual, fontFamily = "", codeFontFamily = "" } = chosen;
  const font = toFontFamily(fontFamily, FONT);
  const codeFont = toFontFamily(codeFontFamily, CODE_FONT);

  useLayoutEffect(() => {
    const { documentElement, activeElement } = document;
    const { style } = documentElement;
    const placeOf = () => activeElement!.getBoundingClientRect().top;
    const before = placeOf();
    style.fontSize = `${fontSize}px`;
    style.setProperty("--font", font);
    style.setProperty("--mono", codeFont);
    // The setting stays where it is, so that the next size is easy to try.
    activeElement!.closest("main")?.scrollBy(0, placeOf() - before);
  }, [fontSize, font, codeFont]);

  return useMemo(() => ({ fontSize, font, codeFont }), [fontSize, font, codeFont]);
}

const SAMPLE = "mmmmwwwwiiiill1234";

/** Whether the browser finds a font. It never says so itself, but text gets another width then. */
export function hasFont(name: string): boolean {
  const context = document.createElement("canvas").getContext("2d")!;
  const measure = (family: string) => {
    context.font = `64px ${family}`;
    return context.measureText(SAMPLE).width;
  };
  return ["monospace", "serif"].some(
    (other) => measure(toFontFamily(name, other)) !== measure(other),
  );
}
