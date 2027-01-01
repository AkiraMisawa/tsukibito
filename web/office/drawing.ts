// What Word and PowerPoint have in common for everything that is drawn.
import type { Box } from "../../shared/slidePlaces.ts";

export const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006/main";
/** Drawings are measured in these */
const PER_POINT = 12_700;

/** Writes lengths in the units of Office. A slide of a template can have another size, so that all of them change by `zoom` */
export class Units {
  readonly zoom: number;

  constructor(zoom = 1) {
    this.zoom = zoom;
  }

  emu = (points: number) => Math.round(points * this.zoom * PER_POINT);
  /** Sizes of texts and spaces between them are written in hundredths of a point. */
  hundredths = (points: number) => Math.round(points * this.zoom * 100);
  /** Where something stands on a slide */
  placeOf = ({ x, y, width, height }: Box, tag = "a:xfrm", more = "") =>
    `<${tag}><a:off x="${this.emu(x)}" y="${this.emu(y)}"/><a:ext cx="${this.emu(width)}" cy="${this.emu(height)}"/>${more}</${tag}>`;
}

export const { emu, hundredths, placeOf } = new Units();
export const toPoints = (emu: number) => emu / PER_POINT;

/** A colour of the theme. `changes` makes it lighter */
export const colour = (name: string, changes = "") => `<a:solidFill><a:schemeClr val="${name}">${changes}</a:schemeClr></a:solidFill>`;

/** The colour of the text, of which so many percent are left. It lets the ground through, which is dark in some templates */
export const faint = (percent: number) => colour("tx1", `<a:alpha val="${percent * 1000}"/>`);

/** The same for a light ground, without anything to be seen through it. The dark colour of the theme is for what has such a ground of its own */
export const pale = (percent: number, ink: "tx1" | "dk1" = "dk1") =>
  colour(ink, `<a:lumMod val="${percent * 1000}"/><a:lumOff val="${(100 - percent) * 1000}"/>`);

export const NO_LINE = "<a:ln><a:noFill/></a:ln>";
