/** The size of the text in pixels. Everything on the screen is measured by it. */
export const fontSizes = { least: 11, usual: 14, most: 22 };

/** Kinds of fonts that every browser knows. They are written without quotes */
const GENERIC = /^(serif|sans-serif|monospace|system-ui)$/;

/** The names in a list such as `Meiryo, "Segoe UI"`, the way VS Code takes it */
export const readFonts = (list: string): string[] =>
  list
    .split(",")
    .map((name) => name.trim().replace(/^(["'])(.*)\1$/, "$2"))
    .filter(Boolean);

/** The fonts of the user for CSS, with those of the app behind them */
export function toFontFamily(list: string, usual: string): string {
  const names = readFonts(list).map((name) => (GENERIC.test(name) ? name : JSON.stringify(name)));
  return [...names, usual].join(", ");
}
