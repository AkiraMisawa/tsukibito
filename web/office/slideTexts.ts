import type { List, ListItem } from "mdast";
import { INDENT, PARAGRAPH, SIZES } from "../../shared/slidePlaces.ts";
import { isText, type SlideText } from "../../shared/slides.ts";
import { Units } from "./drawing.ts";
import { escape, type OfficeFile } from "./file.ts";
import { markOf, runsOf, type Run } from "./runs.ts";
import { LEVELS, LINES } from "./slideParts.ts";

export type Look = {
  /** In points. Without one, it is that of the layout */
  size?: number;
  isBold?: boolean;
  fill?: string;
  /** For each level of a list, whether the layout has a bullet for it */
  bullets?: boolean[];
};

/** Texts outside of the layout of a slide have to name the fonts of the theme themselves. */
export const FREE_LIST = `<a:lstStyle>${LEVELS.map(
  (level) => `<a:lvl${level}pPr><a:defRPr><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/></a:defRPr></a:lvl${level}pPr>`,
).join("")}</a:lstStyle>`;
/** The room for a number, for the size of the text */
const NUMBER = 1.6;
const BULLET = `<a:buFont typeface="Arial"/><a:buChar char="\u2022"/>`;

/** Writes the texts of a slide or of its notes, whose links belong to that part of the file */
export class SlideTexts {
  readonly #file: OfficeFile;
  readonly #part: string;
  readonly #units: Units;

  constructor(file: OfficeFile, part: string, units = new Units()) {
    this.#file = file;
    this.#part = part;
    this.#units = units;
  }

  /** With a size, they bring the space around them, too, and the bullets that the layout doesn't have. */
  paragraphs(nodes: SlideText[], look: Look = {}, level = 0): string {
    const { emu, hundredths } = this.#units;
    const isFree = look.size !== undefined;
    const hasBullet = !isFree || look.bullets?.[level];
    const size = look.size ?? SIZES[0];
    const step = emu(INDENT * size);
    const spaced = `<a:lnSpc><a:spcPct val="${LINES}"/></a:lnSpc><a:spcBef><a:spcPts val="${hundredths(PARAGRAPH * size)}"/></a:spcBef>`;
    /** `hanging` is how far a text stands from its bullet. Without one, the layout says that */
    const write = (runs: Run[], bullet: string | null, hanging?: number) => {
      const indent = hanging === undefined ? "" : ` marL="${step * level + hanging}" indent="${-hanging}"`;
      const place = bullet === null ? ` marL="${step * level}" indent="0"` : indent;
      const about = `<a:pPr${place} lvl="${Math.min(level, LEVELS.length - 1)}">${isFree ? spaced : ""}${bullet ?? "<a:buNone/>"}</a:pPr>`;
      return `<a:p>${about}${this.join(runs, look)}</a:p>`;
    };
    const item = ({ ordered, start }: List, { checked, children }: ListItem) =>
      children.filter(isText).map((child, index) => {
        if (child.type === "list") return this.paragraphs([child], look, level + 1);
        const runs = runsOf(child.children);
        if (index === 0 && checked == null) {
          return ordered ? write(runs, numberFrom(start ?? 1), emu(NUMBER * size)) : hasBullet ? write(runs, "") : write(runs, BULLET, step);
        }
        return write(index === 0 ? [{ text: markOf(checked) }, ...runs] : runs, null);
      });
    return nodes
      .flatMap((node) => (node.type === "list" ? node.children.flatMap((each) => item(node, each)) : write(runsOf(node.children), null)))
      .join("");
  }

  line = (runs: Run[], look?: Look) => `<a:p>${this.join(runs, look)}</a:p>`;

  join = (runs: Run[], look?: Look) => runs.map((run) => this.#run(run, look)).join("");

  #run({ text, link, bold, italic, struck, code }: Run, { size, isBold, fill = "" }: Look = {}): string {
    if (text === "\n") return "<a:br/>";
    const marks = [
      ` lang="${languageOf(text)}"`,
      size ? ` sz="${this.#units.hundredths(size)}"` : "",
      isBold || bold ? ' b="1"' : "",
      italic ? ' i="1"' : "",
      struck ? ' strike="sngStrike"' : "",
    ].join("");
    const font = code ? `<a:latin typeface="Consolas"/>` : "";
    const press = link ? `<a:hlinkClick r:id="${this.#file.link(this.#part, link)}"/>` : "";
    return `<a:r><a:rPr${marks}>${fill}${font}${press}</a:rPr><a:t>${escape(text)}</a:t></a:r>`;
  }
}

const numberFrom = (start: number) => `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod" startAt="${start}"/>`;

/** For the spelling, and for programs that choose the font by it */
export const languageOf = (text: string) => (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(text) ? "ja-JP" : "en-US");
