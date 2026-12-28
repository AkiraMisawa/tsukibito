import {
  CellAddress,
  CellFormatChange,
  CellRange,
  Entry,
  NumberFormat,
  SheetEdit,
  Workbook,
  type EntryOfCell,
  type Sheet,
  type TypedCell,
} from "@ex-grid/sheet-engine";
import { openXlsxWorkbook, saveCsvWorkbook, saveXlsxWorkbook } from "@ex-grid/sheet-xlsx";
import {
  adopt,
  fieldsOf,
  isFormula,
  isHeader,
  lostOf,
  openWorkbook,
  setToday,
  typedOf,
  WRITTEN,
  type Formatted,
  type Untouched,
  type Unwritten,
} from "../shared/workbook.ts";
import { replaceOnce } from "./projects.ts";

/** What stands above each sheet if there are several. A formula can't look like this */
const HEADING = /^=== (.+) ===(?:\n|$)/gm;
/** A field with what ends it. Quotes in one are doubled */
const FIELD = /("(?:[^"]|"")*"|[^,\n]*)(,|\n|$)/y;
/** How the result of a formula is shown, at its end */
const FORMAT = /^(=.*\S) \{([^{}]+)\}$/s;
const FIRST_SHEET = "Sheet1";
const MAX_NAMED = 5;
/** Characters. Longer texts of a new sheet are cut off on the screen */
const [MIN_WIDTH, MAX_WIDTH] = [8, 40];
/** Characters that take the place of two others */
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\uFF01-\uFF60]/gu;

/** A workbook, and what the model has to know about it */
type Written = { bytes: Uint8Array; notes: string[] };
/** `from` and `to` are places in the whole text. */
type Field = { row: number; column: number; text: string; from: number; to: number };

export const isSpreadsheet = (file: string) => /\.xlsx$/i.test(file);

/** A workbook as models read it: a CSV for each sheet, with the formulas or with their results */
export async function readSpreadsheet(bytes: Uint8Array, formulas: boolean): Promise<string> {
  const { book } = await open(bytes);
  if (formulas) return textOf(book);
  const results = book.sheets.map(async ({ name }) => {
    const blob = await saveCsvWorkbook(book, { sheet: name, byteOrderMark: false });
    return (await blob.text()).replaceAll("\r\n", "\n").trimEnd();
  });
  return joinSheets(book, await Promise.all(results));
}

/**
 * Makes a workbook of what a model has written, in the form that it reads. With `former`, changes
 * only what differs.
 */
export async function writeSpreadsheet(text: string, former?: Uint8Array): Promise<Written> {
  const old = former && (await open(former));
  const wanted = parse(text.replaceAll("\r\n", "\n"), old?.book);
  if (old) return save(old.book, [...old.notes, ...change(old.book, wanted)]);
  wanted.book.sheets.forEach((sheet) => arrange(wanted.book, sheet));
  return save(wanted.book, []);
}

/** Puts another text in place of a part of what the model has read. The formulas around it follow what moves. */
export async function correctSpreadsheet(former: Uint8Array, part: string, content: string): Promise<Written> {
  const { book, notes } = await open(former);
  const [old, next] = [part, content].map((lines) => lines.replaceAll("\r\n", "\n")) as [string, string];
  const text = textOf(book);
  const wanted = parse(replaceOnce(text, old, next), book);
  const from = text.indexOf(old);
  const untouched: Untouched = new Map();
  const parts = { text, from, oldEnd: from + old.length, end: from + next.length };
  for (const { name, fields } of parse(text, book).sheets) {
    const now = wanted.sheets.find((sheet) => sheet.name === name);
    if (now) untouched.set(name, untouchedOf(fields, now.fields, parts));
  }
  return save(book, [...notes, ...change(book, wanted, untouched)]);
}

async function open(bytes: Uint8Array): Promise<{ book: Workbook; notes: string[] }> {
  const { document, report } = await openXlsxWorkbook(bytes, WRITTEN);
  const lost = [...new Set(lostOf(report).map(({ description }) => description))];
  const unread = report.unreadCells.map(({ sheet, cell, formula }) => `${sheet}!${cell} is ${formula}`);
  const notes = [
    ...(lost.length > 0 ? [`The app can't keep this, so it is only in the version before:\n${listOf(lost)}`] : []),
    ...(unread.length > 0 ? [`The app can't calculate these. They keep their last result:\n${listOf(unread)}`] : []),
  ];
  return { book: openWorkbook(document), notes };
}

async function save(book: Workbook, notes: string[]): Promise<Written> {
  const errors = book.sheets.flatMap((sheet) =>
    sheet.entryAddresses
      .filter((cell) => sheet.getEntry(cell)!.isFormula && sheet.getValue(cell)?.isError)
      .map((cell) => `${sheet.name}!${cell} is ${sheet.getValue(cell)}`),
  );
  const blob = await saveXlsxWorkbook(book, { unreadFormulas: "values" });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { bytes, notes: errors.length > 0 ? [...notes, listOf(errors)] : notes };
}

function change(book: Workbook, wanted: Parsed, untouched?: Untouched): string[] {
  const nameOf = ({ sheet, place, formula }: Unwritten) => `${sheet}!${place} is ${formula}`;
  const { followed, short } = adopt(book, wanted.book, untouched, wanted.formatted);
  return [
    ...(followed.length > 0 ? [`Formulas around it have followed:\n${listOf(followed.map(nameOf))}`] : []),
    ...(short.length > 0 ? [`These end above a new row. Do they miss it?\n${listOf(short.map(nameOf))}`] : []),
  ];
}

function textOf(book: Workbook): string {
  const quote = (field: string) =>
    /[",\n\r]|^\s|\s$/.test(field) ? `"${field.replaceAll('"', '""')}"` : field;
  const plain = withoutFormats(book);
  const formatOf = (sheet: Sheet, address: CellAddress) => {
    const { code, isUnread } = sheet.getNumberFormat(address);
    const isKnown = isUnread || code === plain.find(sheet.name)!.getNumberFormat(address).code;
    return isKnown ? "" : ` {${code}}`;
  };
  const toCsv = (sheet: Sheet) =>
    fieldsOf(sheet).map((fields, row) =>
      fields
        .map((field, column) => (isFormula(field) ? field + formatOf(sheet, new CellAddress(row, column)) : field))
        .map(quote)
        .join(","),
    );
  return joinSheets(book, book.sheets.map((sheet) => toCsv(sheet).join("\n")));
}

/** The workbook if nobody had said how its formulas are shown. They take the look of what they name, as in Excel. */
function withoutFormats(book: Workbook): Workbook {
  const plain = openWorkbook(book.toDocument());
  const formulasIn = (sheet: Sheet) => sheet.entryAddresses.filter((cell) => sheet.getEntry(cell)!.isFormula);
  for (const sheet of plain.sheets) {
    plain.unprotect(sheet.name);
    plain.do(sheet.name, SheetEdit.setNumberFormatOf(formulasIn(sheet), undefined));
  }
  for (const sheet of plain.sheets) {
    const formulas = formulasIn(sheet).map((cell): TypedCell => [cell, sheet.getEntry(cell)!.formula!]);
    plain.do(sheet.name, SheetEdit.enterMany(formulas));
  }
  return plain;
}

function joinSheets({ sheets }: Workbook, texts: string[]): string {
  if (texts.length === 1) return texts[0]!;
  return texts.map((text, index) => `=== ${sheets[index]!.name} ===\n${text}`).join("\n");
}

type Parsed = { book: Workbook; formatted: Formatted; sheets: { name: string; fields: Field[] }[] };

/** Reads what a model has written. Throws what is wrong with the formulas. */
function parse(text: string, former?: Workbook): Parsed {
  const sheets = sheetsIn(text, former).map(({ name, from, to }) => ({ name, fields: fieldsIn(text, from, to) }));
  const book = new Workbook(WRITTEN, sheets.map(({ name }) => name));
  setToday(book);
  const formatted: Formatted = new Map();
  const problems: string[] = [];
  for (const { name, fields } of sheets) {
    const unread = unreadIn(former?.find(name));
    const cells: TypedCell[] = [];
    const kept: EntryOfCell[] = [];
    const formats: { cell: CellAddress; code: string }[] = [];
    for (const { row, column, text } of fields.filter(({ text }) => text)) {
      const cell = new CellAddress(row, column);
      const [, formula, code] = FORMAT.exec(text) ?? [];
      const typed = formula ?? typedOf(text);
      if (code) formats.push({ cell, code });
      if (unread.has(typed)) {
        kept.push([cell, unread.get(typed)]);
        continue;
      }
      const problem = isFormula(typed) && problemOf(typed, code);
      if (problem) problems.push(`${name}!${cell}: ${problem}`);
      cells.push([cell, typed]);
    }
    if (problems.length > 0) continue;
    book.do(name, SheetEdit.enterMany(cells));
    book.do(name, SheetEdit.setEntries(kept));
    for (const [code, same] of Map.groupBy(formats, ({ code }) => code)) {
      const cells = same.map(({ cell }) => cell);
      book.do(name, SheetEdit.setNumberFormatOf(cells, NumberFormat.parse(code)));
    }
    formatted.set(name, new Set(formats.map(({ cell }) => cell.toString())));
  }
  if (problems.length > 0) throw new Error(listOf(problems));
  return { book, formatted, sheets };
}

/** The formulas in a file from elsewhere that ExSheet can't read. They can stay, but not be written. */
function unreadIn(sheet?: Sheet): Map<string, Entry> {
  const entries = sheet?.entryAddresses.map((cell) => sheet.getEntry(cell)!) ?? [];
  return new Map(entries.filter(({ unread }) => unread).map((entry) => [entry.formula!, entry]));
}

/** Where each sheet begins and ends. Its heading can be left out if there is only one. */
function sheetsIn(text: string, former?: Workbook): { name: string; from: number; to: number }[] {
  const names = former?.sheets.map(({ name }) => name) ?? [FIRST_SHEET];
  const headings = [...text.matchAll(HEADING)];
  if (headings.length === 0 && names.length === 1) return [{ name: names[0]!, from: 0, to: text.length }];
  if (headings.length === 0 || text.slice(0, headings[0]!.index).trim()) {
    throw new Error(`Write === Name === above each sheet. There is ${names.join(", ")}`);
  }
  return headings.map(({ 0: heading, 1: name, index }, position) => {
    return { name: name!, from: index + heading.length, to: headings[position + 1]?.index ?? text.length };
  });
}

function fieldsIn(text: string, from: number, to: number): Field[] {
  const csv = text.slice(from, to).trimEnd();
  const fields: Field[] = [];
  let [row, column] = [0, 0];
  for (FIELD.lastIndex = 0; FIELD.lastIndex < csv.length; ) {
    const start = FIELD.lastIndex;
    const match = FIELD.exec(csv);
    if (!match || (match[1]!.startsWith('"') && !/^"(?:[^"]|"")*"$/.test(match[1]!))) {
      const line = csv.slice(start).split("\n")[0];
      throw new Error(`Put a field with commas or quotes in quotes, and double those in it: ${line}`);
    }
    const [, field, end] = match as unknown as [string, string, string];
    const content = field.startsWith('"') ? field.slice(1, -1).replaceAll('""', '"') : field;
    fields.push({ row, column, text: content, from: from + start, to: from + start + field.length });
    if (end === "\n") [row, column] = [row + 1, 0];
    else column++;
  }
  return fields;
}

type Parts = {
  /** The former one */
  text: string;
  /** Where the part begins, and where it ends in the former text and in the new one */
  from: number;
  oldEnd: number;
  end: number;
};

/** What stays of a sheet when a part of the text becomes another one */
function untouchedOf(old: Field[], now: Field[], { text, from, oldEnd, end }: Parts) {
  const place = ({ row, column }: Field) => new CellAddress(row, column).toString();
  const count = (fields: Field[], isIn: (row: Field[]) => boolean) =>
    [...Map.groupBy(fields, ({ row }) => row).values()].filter(isIn).length;
  // Otherwise the part was the end or the beginning of the field next to it.
  const [startsField, endsField] = [text[from], text[oldEnd - 1]].map((character) => /[,\n]/.test(character!));
  const isBefore = (field: Field) => field.to < from || (field.to === from && startsField);
  const isAfter = (field: Field) => field.from > end || (field.from === end && endsField);
  return {
    cells: new Set(now.filter((field) => isBefore(field) || isAfter(field)).map(place)),
    rowsAbove: count(now, (row) => row.at(-1)!.to < from),
    // The row after it can have got a new beginning.
    rowsBelow: Math.min(
      count(old, (row) => row[0]!.from >= oldEnd),
      count(now, (row) => row[0]!.from >= end),
    ),
  };
}

function problemOf(formula: string, format?: string): string | null {
  try {
    Entry.parse(formula, WRITTEN);
    if (format) NumberFormat.parse(format);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

/** Makes a new sheet easy to read, because the model can't. */
function arrange(book: Workbook, sheet: Sheet): void {
  const rows = fieldsOf(sheet);
  const width = Math.max(0, ...rows.map(({ length }) => length));
  for (let column = 0; column < width; column++) {
    const lengths = rows.map((_, row) => lengthOf(sheet.getDisplay(new CellAddress(row, column)).text));
    const characters = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, ...lengths) + 2);
    book.do(sheet.name, SheetEdit.setColumnWidth(CellRange.wholeColumns(column, column), characters));
  }
  const header = rows.findIndex((_, index) => isHeader(rows, index));
  if (header < 0) return;
  const range = new CellRange(new CellAddress(header, 0), new CellAddress(header, width - 1));
  book.do(sheet.name, SheetEdit.setCellFormat([range], new CellFormatChange({ bold: true })));
}

const lengthOf = (text: string) => text.length + (text.match(WIDE)?.length ?? 0);

function listOf(all: string[]): string {
  const more = all.length - MAX_NAMED;
  return [...all.slice(0, MAX_NAMED), ...(more > 0 ? [`and ${more} more`] : [])].join("\n");
}
