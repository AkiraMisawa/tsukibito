// What a report in Word has besides its text: the paper, the page numbers and the styles.
import { OfficeFile } from "./file.ts";
import { theme, THEME_TYPE } from "./theme.ts";

export const TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml";
export const MAIN_TYPE = `${TYPE}.document.main+xml`;
export const LISTS_TYPE = `${TYPE}.numbering+xml`;
export const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PLACING = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
export const NAMES = `xmlns:w="${WORD}" xmlns:r="${RELATIONS}" xmlns:wp="${PLACING}"`;
const DOCUMENT = "word/document.xml";

/** What the app calls its styles. A template can have other names for them */
export type StyleName = keyof typeof STYLES | "Hyperlink";

/** A file of Word that only needs its text: the plain one of the app, or a template */
export type ReportFrame = {
  file: OfficeFile;
  /** The part for the text */
  main: string;
  /** What the text has on a page, in points */
  area: { width: number; height: number };
  /** The ids of the styles */
  styles: Record<StyleName, string>;
  /** The first ids that are free for lists and for how they look */
  firstList: number;
  firstListLook: number;
  /** Writes the text and its lists, and with them the last parts of the file. */
  finish: (body: string, lists: { looks: string; lists: string }) => void;
};

/** Comes with Word on Windows and on Macs, for Japanese and English */
const FONT = "Yu Gothic";
const [INK, DIM] = ["17191C", "5C626A"];
/** Word counts in twentieths of a point */
export const TWENTIETHS = 20;
/** A4 */
const PAPER = { width: 11_906, height: 16_838, edge: 1_304 };
export const TEXT_AREA = {
  width: (PAPER.width - 2 * PAPER.edge) / TWENTIETHS,
  height: (PAPER.height - 2 * PAPER.edge) / TWENTIETHS,
};

/** All lengths are in points */
type Look = { size?: number; isBold?: boolean; isDim?: boolean; before?: number; after: number; left?: number };

type Style = Look & {
  /** As Word calls it in every language. The first letter is a small one for some, a capital for others */
  name: string;
  /** For headings, from 0 on. They stay with what follows */
  level?: number;
  staysWithNext?: boolean;
};

const heading = (depth: number, look: Look): Style => ({ name: `heading ${depth}`, ...look, isBold: true, level: depth - 1, staysWithNext: true });
const LOWER = { before: 10, after: 4 };

const STYLES = {
  Title: { name: "Title", size: 20, isBold: true, after: 12, staysWithNext: true },
  Heading1: heading(1, { size: 14, before: 18, after: 6 }),
  Heading2: heading(2, { size: 12, before: 14, after: 4 }),
  Heading3: heading(3, LOWER),
  Heading4: heading(4, LOWER),
  Heading5: heading(5, LOWER),
  Heading6: heading(6, LOWER),
  Caption: { name: "caption", size: 9.5, isBold: true, before: 10, after: 4, staysWithNext: true },
  Source: { name: "Source", size: 8.5, isDim: true, before: 4, after: 10 },
  Quote: { name: "Quote", isDim: true, after: 6, left: 21 },
  Footer: { name: "footer", size: 9, isDim: true, after: 0 },
} satisfies Record<string, Style>;
const HYPERLINK = `<w:name w:val="Hyperlink"/><w:rPr><w:color w:val="1D4FB8" w:themeColor="hyperlink"/><w:u w:val="single"/></w:rPr>`;

/** The styles of the app with the names that they have in every language of Word, and what a file says about each */
export const ownStyles = [
  ...Object.entries(STYLES).map(([id, style]) => ({ id: id as StyleName, name: style.name, write: writeStyle(style) })),
  { id: "Hyperlink" as const, name: "Hyperlink", write: (id: string) => `<w:style w:type="character" w:styleId="${id}">${HYPERLINK}</w:style>` },
];

/** A file that looks like the reports in the app */
export function plainReport(): ReportFrame {
  const file = new OfficeFile();
  file.relate("", "officeDocument", DOCUMENT);
  file.relate(DOCUMENT, "styles", "word/styles.xml");
  file.relate(DOCUMENT, "theme", "word/theme/theme1.xml");
  file.relate(DOCUMENT, "settings", "word/settings.xml");
  file.relate(DOCUMENT, "numbering", "word/numbering.xml");
  file.add("word/theme/theme1.xml", THEME_TYPE, theme(FONT));
  // Or Word would lay it out as its version of 2007 did.
  const mode = `<w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>`;
  file.add("word/settings.xml", `${TYPE}.settings+xml`, `<w:settings ${NAMES}><w:compat>${mode}</w:compat></w:settings>`);
  file.add("word/styles.xml", `${TYPE}.styles+xml`, `<w:styles ${NAMES}>${DEFAULTS}${ownStyles.map(({ id, write }) => write(id, "Normal")).join("")}</w:styles>`);
  const field = [`<w:fldChar w:fldCharType="begin"/>`, `<w:instrText>PAGE</w:instrText>`, `<w:fldChar w:fldCharType="end"/>`];
  const number = field.map((part) => `<w:r>${part}</w:r>`).join("");
  file.add(
    "word/footer1.xml",
    `${TYPE}.footer+xml`,
    `<w:ftr ${NAMES}><w:p><w:pPr><w:pStyle w:val="Footer"/><w:jc w:val="right"/></w:pPr>${number}</w:p></w:ftr>`,
  );
  return {
    ...{ file, main: DOCUMENT, area: TEXT_AREA, firstList: 1, firstListLook: 0 },
    styles: Object.fromEntries(ownStyles.map(({ id }) => [id, id])) as Record<StyleName, string>,
    finish: (body, { looks, lists }) => {
      file.add(DOCUMENT, MAIN_TYPE, `<w:document ${NAMES}><w:body>${body}${pagesOf(file)}</w:body></w:document>`);
      file.add("word/numbering.xml", LISTS_TYPE, `<w:numbering ${NAMES}>${looks}${lists}</w:numbering>`);
    },
  };
}

/** The end of the text, which says what the pages are like */
function pagesOf(file: OfficeFile): string {
  const footer = file.relate(DOCUMENT, "footer", "word/footer1.xml");
  const { width, height, edge } = PAPER;
  return `<w:sectPr><w:footerReference w:type="default" r:id="${footer}"/><w:pgSz w:w="${width}" w:h="${height}"/><w:pgMar w:top="${edge}" w:right="${edge}" w:bottom="${edge}" w:left="${edge}" w:header="600" w:footer="600" w:gutter="0"/></w:sectPr>`;
}

/** What a piece of text looks like. The order of the elements is fixed */
export function lookOf({ size, isBold, isDim }: Omit<Look, "after">): string {
  const colour = isDim ? `<w:color w:val="${DIM}"/>` : "";
  return `${isBold ? "<w:b/>" : ""}${colour}${size ? `<w:sz w:val="${size * 2}"/><w:szCs w:val="${size * 2}"/>` : ""}`;
}

function writeStyle({ name, before = 0, after, left, level, staysWithNext, ...look }: Style): (id: string, normal: string) => string {
  const place = [
    staysWithNext ? "<w:keepNext/>" : "",
    `<w:spacing w:before="${before * TWENTIETHS}" w:after="${after * TWENTIETHS}"/>`,
    left ? `<w:ind w:left="${left * TWENTIETHS}"/>` : "",
    level === undefined ? "" : `<w:outlineLvl w:val="${level}"/>`,
  ];
  return (id, normal) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="${normal}"/><w:next w:val="${normal}"/><w:qFormat/><w:pPr>${place.join("")}</w:pPr><w:rPr>${lookOf(look)}</w:rPr></w:style>`;
}

/** The styles on which the others are based */
const DEFAULTS = `<w:docDefaults>
<w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:eastAsiaTheme="minorEastAsia" w:hAnsiTheme="minorHAnsi"/><w:color w:val="${INK}"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-US" w:eastAsia="ja-JP"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault>
</w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style>
<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
`;
