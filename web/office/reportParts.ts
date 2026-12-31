// What a report in Word has besides its text: the paper, the page numbers and the styles.
import type { OfficeFile } from "./file.ts";
import { theme, THEME_TYPE } from "./theme.ts";

export const TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml";
const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PLACING = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
export const NAMES = `xmlns:w="${WORD}" xmlns:r="${RELATIONS}" xmlns:wp="${PLACING}"`;
export const DOCUMENT = "word/document.xml";

/** Comes with Word on Windows and on Macs, for Japanese and English */
const FONT = "Yu Gothic";
const [INK, DIM] = ["17191C", "5C626A"];
/** Word counts in twentieths of a point */
export const TWENTIETHS = 20;
/** A4 */
const PAPER = { width: 11_906, height: 16_838, edge: 1_304 };
/** What the text has, in points */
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

const HEADINGS = [
  { size: 14, before: 18, after: 6 },
  { size: 12, before: 14, after: 4 },
  { before: 10, after: 4 },
];

/** By their ids */
const STYLES: Record<string, Style> = {
  Title: { name: "Title", size: 20, isBold: true, after: 12, staysWithNext: true },
  ...Object.fromEntries(
    [1, 2, 3, 4, 5, 6].map((depth) => {
      const look = HEADINGS[Math.min(depth, HEADINGS.length) - 1]!;
      return [`Heading${depth}`, { name: `heading ${depth}`, ...look, isBold: true, level: depth - 1, staysWithNext: true }];
    }),
  ),
  Caption: { name: "caption", size: 9.5, isBold: true, before: 10, after: 4, staysWithNext: true },
  Source: { name: "Source", size: 8.5, isDim: true, before: 4, after: 10 },
  Quote: { name: "Quote", isDim: true, after: 6, left: 21 },
  Footer: { name: "footer", size: 9, isDim: true, after: 0 },
};

export function addReportParts(file: OfficeFile): void {
  file.relate("", "officeDocument", DOCUMENT);
  file.relate(DOCUMENT, "styles", "word/styles.xml");
  file.relate(DOCUMENT, "theme", "word/theme/theme1.xml");
  file.relate(DOCUMENT, "settings", "word/settings.xml");
  file.relate(DOCUMENT, "numbering", "word/numbering.xml");
  file.add("word/theme/theme1.xml", THEME_TYPE, theme(FONT));
  // Or Word would lay it out as its version of 2007 did.
  const mode = `<w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>`;
  file.add("word/settings.xml", `${TYPE}.settings+xml`, `<w:settings ${NAMES}><w:compat>${mode}</w:compat></w:settings>`);
  file.add("word/styles.xml", `${TYPE}.styles+xml`, `<w:styles ${NAMES}>${DEFAULTS}${Object.entries(STYLES).map(write).join("")}</w:styles>`);
  const field = [`<w:fldChar w:fldCharType="begin"/>`, `<w:instrText>PAGE</w:instrText>`, `<w:fldChar w:fldCharType="end"/>`];
  const number = field.map((part) => `<w:r>${part}</w:r>`).join("");
  file.add(
    "word/footer1.xml",
    `${TYPE}.footer+xml`,
    `<w:ftr ${NAMES}><w:p><w:pPr><w:pStyle w:val="Footer"/><w:jc w:val="right"/></w:pPr>${number}</w:p></w:ftr>`,
  );
}

/** The end of the text, which says what the pages are like */
export function pagesOf(file: OfficeFile): string {
  const footer = file.relate(DOCUMENT, "footer", "word/footer1.xml");
  const { width, height, edge } = PAPER;
  return `<w:sectPr><w:footerReference w:type="default" r:id="${footer}"/><w:pgSz w:w="${width}" w:h="${height}"/><w:pgMar w:top="${edge}" w:right="${edge}" w:bottom="${edge}" w:left="${edge}" w:header="600" w:footer="600" w:gutter="0"/></w:sectPr>`;
}

/** What a piece of text looks like. The order of the elements is fixed */
export function lookOf({ size, isBold, isDim }: Omit<Look, "after">): string {
  const colour = isDim ? `<w:color w:val="${DIM}"/>` : "";
  return `${isBold ? "<w:b/>" : ""}${colour}${size ? `<w:sz w:val="${size * 2}"/><w:szCs w:val="${size * 2}"/>` : ""}`;
}

function write([id, { name, before = 0, after, left, level, staysWithNext, ...look }]: [string, Style]): string {
  const place = [
    staysWithNext ? "<w:keepNext/>" : "",
    `<w:spacing w:before="${before * TWENTIETHS}" w:after="${after * TWENTIETHS}"/>`,
    left ? `<w:ind w:left="${left * TWENTIETHS}"/>` : "",
    level === undefined ? "" : `<w:outlineLvl w:val="${level}"/>`,
  ];
  return `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>${place.join("")}</w:pPr><w:rPr>${lookOf(look)}</w:rPr></w:style>`;
}

/** The styles on which the others are based */
const DEFAULTS = `<w:docDefaults>
<w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:eastAsiaTheme="minorEastAsia" w:hAnsiTheme="minorHAnsi"/><w:color w:val="${INK}"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-US" w:eastAsia="ja-JP"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault>
</w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style>
<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="1D4FB8" w:themeColor="hyperlink"/><w:u w:val="single"/></w:rPr></w:style>
`;
