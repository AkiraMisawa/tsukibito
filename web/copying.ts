import type { NumberStyle } from "./table.ts";

/** What a copy puts on the clipboard. Mails, documents and spreadsheets take the HTML, all others the text */
export type Copied = { html: string; text: string };

export type CopiedColumn = {
  header: string;
  /** Set if the column has numbers. null if nothing is known about how they are shown */
  number?: NumberStyle | null;
};

export type CopiedCell = {
  /** What the app shows */
  text: string;
  /** The exact value */
  number: number | null;
};

// Mails are read on a light ground, whatever the app looks like. Nobody else has its font.
const TEXT = "font-family:Arial,sans-serif;font-size:10pt;color:#17191c";
const CELL = "border:1px solid #c3c8cf;padding:3px 8px;vertical-align:top";
const HEADER = `${CELL};background:#f4f5f6;font-weight:bold;text-align:left`;
const HEADING = "font-size:10pt;font-weight:bold;margin:10pt 0 3pt";
const CODE = "font-family:Consolas,Menlo,monospace;font-size:9.5pt";

/** Tells Excel to leave a cell as it is written */
const AS_TEXT = 'mso-number-format:"\\@"';

const STYLES: Record<string, string> = {
  h1: HEADING,
  h2: HEADING,
  h3: HEADING,
  h4: HEADING,
  h5: HEADING,
  h6: HEADING,
  p: "margin:0 0 8pt",
  ul: "margin:0 0 8pt",
  ol: "margin:0 0 8pt",
  li: "margin:0 0 2pt",
  blockquote: "margin:0 0 8pt;padding-left:10pt;border-left:2px solid #c3c8cf;color:#5c626a",
  pre: `${CODE};margin:0 0 8pt;padding:6pt;background:#f4f5f6;white-space:pre-wrap`,
  code: CODE,
  hr: "border:0;border-top:1px solid #c3c8cf",
  // Some mails don't hand their font on to a table.
  table: `${TEXT};border-collapse:collapse;margin:0 0 8pt`,
  thead: "",
  tbody: "",
  tr: "",
  th: HEADER,
  td: CELL,
  a: "color:#1d4fb8",
  strong: "",
  em: "",
  br: "",
  del: "background:#fdebe8;text-decoration:line-through",
  ins: "background:#e3f5e9;text-decoration:none",
};

/** The grids on the screen. They draw only the rows in view, so they say themselves what they have. */
export const gridCopies = new WeakMap<Element, () => Copied>();

/** What an element shows. Buttons and pictures are left out. `text` is for where there is no HTML. */
export function copyShown(shown: Element, text: string): Copied {
  const only = shown.children.length === 1 && gridCopies.get(shown.firstElementChild!);
  if (only) return only();
  const content = [...shown.childNodes].map(write).join("");
  return { html: page(`<div style="${TEXT}">${content}</div>`), text };
}

function write(node: Node): string {
  if (node instanceof Text) return escape(node.data);
  if (!(node instanceof HTMLElement)) return "";
  const grid = gridCopies.get(node);
  if (grid) return fragment(grid().html);
  const tag = node.localName;
  if (tag === "button") return "";
  if (node instanceof HTMLInputElement) return node.checked ? "\u2611" : "\u2610";
  const children = [...node.childNodes].map(write).join("");
  const style = STYLES[tag];
  if (style === undefined) return mark(node, children);
  // Links between files lead nowhere outside of the app.
  if (tag === "a" && !/^https?:/.test(node.getAttribute("href") ?? "")) return children;
  const attributes = ["href", "start"].flatMap((name) => {
    const value = node.getAttribute(name);
    return value === null ? [] : ` ${name}="${escape(value)}"`;
  });
  const more = [
    ...(node.style.textAlign ? [`text-align:${node.style.textAlign}`] : []),
    ...(tag === "td" && isMisread(node.textContent) ? [AS_TEXT] : []),
  ];
  const styles = [...(style ? [style] : []), ...more].join(";");
  const open = `<${tag}${attributes.join("")}${styles && ` style='${styles}'`}>`;
  if (tag === "br" || tag === "hr") return open;
  // On the screen, a margin is between them.
  const gap = tag === "del" && node.nextSibling instanceof HTMLModElement ? " " : "";
  return `${open}${children}</${tag}>${gap}`;
}

/** Whole lines and paragraphs that a comparison marks */
function mark(node: HTMLElement, content: string): string {
  const kind = node.matches(".minus, .part.old") ? "del" : node.matches(".plus, .part.new") ? "ins" : null;
  if (!kind) return content;
  const tag = node.localName === "span" ? "span" : "div";
  return `<${tag} style="${STYLES[kind]}">${content}</${tag}>`;
}

/** Cells of a table. Each has the text that the app shows and, for spreadsheets, the exact number with its format. */
export function copyCells(columns: CopiedColumn[], rows: CopiedCell[][], withHeader: boolean): Copied {
  const header = columns.map(({ header }) => ({ text: header, number: null }));
  const lines = withHeader ? [header, ...rows] : rows;
  const cells = lines.map((cells) => {
    const isHeader = cells === header;
    const tag = isHeader ? "th" : "td";
    const inner = cells.map((cell, index) => {
      const { style, attributes } = forSpreadsheet(cell, columns[index]!.number ?? null);
      const align = !isHeader && columns[index]!.number !== undefined ? ";text-align:right" : "";
      return `<${tag}${attributes} style='${isHeader ? HEADER : CELL}${align}${style}'>${escape(cell.text)}</${tag}>`;
    });
    return `<tr>${inner.join("")}</tr>`;
  });
  return {
    html: page(`<table style="${STYLES.table}">${cells.join("")}</table>`),
    text: lines.map((cells) => `${cells.map(({ text }) => quote(text)).join("\t")}\r\n`).join(""),
  };
}

/** Excel reads `x:num` and `mso-number-format`. Google Sheets has attributes of its own. */
function forSpreadsheet({ text, number }: CopiedCell, shown: NumberStyle | null) {
  if (number === null) {
    const style = isMisread(text) ? `;${AS_TEXT}` : "";
    return { style, attributes: google({ 1: 2, 2: text }) };
  }
  const percent = shown?.suffix.trim() === "%";
  const value = percent ? Number((number / 100).toPrecision(15)) : number;
  const attributes = ` x:num="${value}"${google({ 1: 3, 3: value })}`;
  if (!shown) return { style: "", attributes };
  const code = numberFormat(shown);
  const format = attribute("data-sheets-numberformat", { 1: percent ? 3 : 2, 2: code, 3: 1 });
  return { style: `;mso-number-format:"${asCss(code)}"`, attributes: attributes + format };
}

const google = (value: object) => attribute("data-sheets-value", value);
const attribute = (name: string, value: object) => ` ${name}="${escape(JSON.stringify(value))}"`;

const NUMBER = /^[+-]?(0|[1-9]\d{0,14}|[1-9]\d{0,2}(,\d{3}){1,4})(\.\d+)?%?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Whether a spreadsheet would make something else of a text, such as a date of "1-2" or 7 of "007", or calculate it */
function isMisread(text: string): boolean {
  return /^[=+\-@]|\d/.test(text) && !NUMBER.test(text) && !DATE.test(text);
}

/** How a number is shown, as a format of a spreadsheet */
export function numberFormat({ prefix, suffix, decimals, grouped, signed }: NumberStyle): string {
  const digits = `${grouped ? "#,##0" : "0"}${decimals > 0 ? `.${"0".repeat(decimals)}` : ""}`;
  const literal = (text: string) => (text ? `"${text}"` : "");
  const end = suffix.trim() === "%" ? suffix : literal(suffix);
  const write = (sign: string) => `${literal(prefix)}${sign}${digits}${end}`;
  if (!prefix && !signed) return write("");
  return [write(signed ? "+" : ""), write("-"), write("")].join(";");
}

/** As Excel writes a format in HTML. After the code of a character, it takes a space as its end. */
function asCss(code: string): string {
  return code.replace(/[^\w*?% \-\u0080-\uffff]/g, (character, index: number) => {
    if (character !== '"') return `\\${character}`;
    return `\\0022${/^[\da-f ]/i.test(code.slice(index + 1)) ? " " : ""}`;
  });
}

const START = "<!--StartFragment-->";
const END = "<!--EndFragment-->";

function page(content: string): string {
  const names = 'xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40"';
  return `<html ${names}><head><meta charset="utf-8"></head><body>${START}${content}${END}</body></html>`;
}

const fragment = (html: string) => html.slice(html.indexOf(START) + START.length, html.lastIndexOf(END));

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** For a field of a text with tabs, as spreadsheets write it */
const quote = (text: string) =>
  /[\t\r\n"]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;

/**
 * Has to run in a click. The newer way to write to the clipboard cleans the HTML, and spreadsheets
 * would miss what is meant for them.
 */
export function copy({ html, text }: Copied): void {
  const put = (event: ClipboardEvent) => {
    event.clipboardData!.setData("text/html", html);
    event.clipboardData!.setData("text/plain", text);
    event.preventDefault();
    // Or a grid that has the focus would copy what is selected in it.
    event.stopImmediatePropagation();
  };
  document.addEventListener("copy", put, { capture: true, once: true });
  try {
    if (!document.execCommand("copy")) throw new Error("The browser does not allow copying");
  } finally {
    document.removeEventListener("copy", put, { capture: true });
  }
}
