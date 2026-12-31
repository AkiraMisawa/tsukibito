// What Word and PowerPoint have in common for everything that is drawn.
import type { Box } from "../../shared/slidePlaces.ts";

export const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006/main";
/** Drawings are measured in these */
const PER_POINT = 12_700;

export const emu = (points: number) => Math.round(points * PER_POINT);
/** Sizes of texts and spaces between them are written in hundredths of a point. */
export const hundredths = (points: number) => Math.round(points * 100);

/** A colour of the theme. `changes` makes it lighter */
export const colour = (name: string, changes = "") => `<a:solidFill><a:schemeClr val="${name}">${changes}</a:schemeClr></a:solidFill>`;

/** The colour of the text, of which so many percent are left */
export const faint = (percent: number) =>
  colour("tx1", `<a:lumMod val="${percent * 1000}"/><a:lumOff val="${(100 - percent) * 1000}"/>`);

export const NO_LINE = "<a:ln><a:noFill/></a:ln>";

/** Where something stands on a slide */
export const placeOf = ({ x, y, width, height }: Box, tag = "a:xfrm", more = "") =>
  `<${tag}><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(width)}" cy="${emu(height)}"/>${more}</${tag}>`;
