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
import type { Origin } from "../shared/projects.ts";
import {
  adopt,
  fieldsOf,
  formatsOf,
  isFormula,
  isHeader,
  lostOf,
  openWorkbook,
  referencesTo,
  resultsOf,
  setToday,
  typedAsData,
  typedOf,
  WRITTEN,
  type Formatted,
  type Untouched,
  type Unwritten,
} from "../shared/workbook.ts";
import { UserError } from "./errors.ts";
import { replaceOnce } from "./projects.ts";

/**
 * What stands above each sheet if there are several, or if the app fills one from a file, whose path
 * is in it, too. A formula can't look like this, and the name of a sheet has no colon.
 */
const HEADING = /^=== ([^:\n]+)(?:: (.+))? ===(?:\n|$)/gm;
/** A field with what ends it. Quotes in one are doubled */
const FIELD = /("(?:[^"]|"")*"|[^,\n]*)(,|\n|$)/y;
/** How the result of a formula is shown, at its end */
const FORMAT = /^(=.*\S) \{([^{}]+)\}$/s;
const FIRST_SHEET = "Sheet1";
const MAX_NAMED = 5;
/** Rows of a sheet from a file that a model sees with the formulas */
const MAX_SAMPLE = 4;
/** Characters. Longer texts of a new sheet are cut off on the screen */
const [MIN_WIDTH, MAX_WIDTH] = [8, 40];
/** Characters that take the place of two others */
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\uFF01-\uFF60]/gu;

/** A workbook, what the model has to know about it, and which files its sheets are from */
type Written = { bytes: Uint8Array; notes: string[]; origins: Origin[] };
/** What is in a file with a table */
export type SourceTable = Pick<Origin, "path" | "modifiedAt"> & { rows: string[][] };
export type Sources = {
  /** Those of the former workbook */
  origins: Origin[];
  read: (path: string) => Promise<SourceTable>;
};
/** `from` and `to` are places in the whole text. */
type Field = { row: number; column: number; text: string; from: number; to: number };

const NO_SOURCES: Sources = {
  origins: [],
  read: (path) => Promise.reject(new Error(`${path} can't be read here`)),
};

export const isSpreadsheet = (file: string) => /\.xlsx$/i.test(file);

/** A workbook as models read it: a CSV for each sheet, with the formulas or with their results */
export async function readSpreadsheet(
  bytes: Uint8Array,
  formulas: boolean,
  origins: Origin[] = [],
): Promise<string> {
  const { book } = await open(bytes);
  if (formulas) return textOf(book, origins);
  const results = book.sheets.map(async ({ name }) => {
    const blob = await saveCsvWorkbook(book, { sheet: name, byteOrderMark: false });
    return (await blob.text()).replaceAll("\r\n", "\n").trimEnd();
  });
  return joinSheets(book, await Promise.all(results), origins);
}

/** What a sheet of a workbook shows, by row, or `exact` with all digits. The first sheet by default */
export async function readSheet(
  bytes: Uint8Array,
  name: string | undefined,
  exact: boolean,
): Promise<{ rows: string[][]; formats: (string | undefined)[] }> {
  const { book } = await open(bytes);
  const sheet = name === undefined ? book.sheets[0] : book.find(name);
  if (!sheet) throw new UserError("sheet-not-found", name);
  return { rows: resultsOf(sheet, exact), formats: formatsOf(sheet) };
}

/**
 * Makes a workbook of what a model has written, in the form that it reads. With `former`, changes
 * only what differs.
 */
export async function writeSpreadsheet(
  text: string,
  former?: Uint8Array,
  sources: Sources = NO_SOURCES,
): Promise<Written> {
  const old = former && (await open(former));
  const wanted = await parse(text.replaceAll("\r\n", "\n"), sources, old?.book);
  if (old) return save(old.book, [...old.notes, ...change(old.book, wanted)], wanted.origins);
  wanted.book.sheets.forEach((sheet) => arrange(wanted.book, sheet));
  return save(wanted.book, [], wanted.origins);
}

/** A workbook with one sheet that holds what a table does. Nothing in it becomes a formula. */
export async function tableToSpreadsheet(rows: string[][]): Promise<Uint8Array> {
  const read = async (path: string) => ({ path, modifiedAt: "", rows });
  return (await writeSpreadsheet(`=== ${FIRST_SHEET}: table ===`, undefined, { origins: [], read })).bytes;
}

/** Puts another text in place of a part of what the model has read. The formulas around it follow what moves. */
export async function correctSpreadsheet(
  former: Uint8Array,
  part: string,
  content: string,
  sources: Sources = NO_SOURCES,
): Promise<Written> {
  const { book, notes } = await open(former);
  const [old, next] = [part, content].map((lines) => lines.replaceAll("\r\n", "\n")) as [string, string];
  const text = textOf(book, sources.origins);
  const wanted = await parse(replaceOnce(text, old, next), sources, book);
  const from = text.indexOf(old);
  const untouched: Untouched = new Map();
  const parts = { text, from, oldEnd: from + old.length, end: from + next.length };
  for (const { name, path, fields } of sheetsIn(text, book)) {
    const now = wanted.sheets.find((sheet) => sheet.name === name);
    if (now && !path && !now.path) untouched.set(name, untouchedOf(fields, now.fields, parts));
  }
  return save(book, [...notes, ...change(book, wanted, untouched)], wanted.origins);
}

/**
 * Fills sheets anew, each with the rows of a file. `mayMiss` names the formulas right above or below
 * a new row. `bytes` is null if the sheets hold all of it already.
 */
export async function refillSpreadsheet(
  former: Uint8Array,
  tables: { sheet: string; rows: string[][] }[],
): Promise<{ bytes: Uint8Array | null; mayMiss: string[] }> {
  const { book } = await open(former);
  const names = tables.map(({ sheet }) => sheet);
  const missing = names.find((name) => !book.find(name));
  if (missing !== undefined) throw new UserError("origin-sheet-missing", missing);
  const wanted = new Workbook(WRITTEN, names);
  for (const { sheet, rows } of tables) wanted.do(sheet, SheetEdit.enterMany(cellsOf(rows, typedAsData)));
  // The protection is against slips of the user.
  const isProtected = names.filter((name) => book.unprotect(name));
  const { changes, mayMiss } = adopt(book, wanted);
  for (const name of isProtected) book.protect(name);
  if (changes.length === 0) return { bytes: null, mayMiss: [] };
  return { bytes: (await save(book, [], [])).bytes, mayMiss: mayMiss.map(placeOf) };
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

async function save(book: Workbook, notes: string[], origins: Origin[]): Promise<Written> {
  const errors = book.sheets.flatMap((sheet) =>
    sheet.entryAddresses
      .filter((cell) => sheet.getEntry(cell)!.isFormula && sheet.getValue(cell)?.isError)
      .map((cell) => `${sheet.name}!${cell} is ${sheet.getValue(cell)}`),
  );
  const blob = await saveXlsxWorkbook(book, { unreadFormulas: "values" });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { bytes, notes: [...notes, ...(errors.length > 0 ? [listOf(errors)] : []), ...fixedIn(book, origins)], origins };
}

/** Says which formulas would need another look whenever a sheet is filled anew. */
function fixedIn(book: Workbook, origins: Origin[]): string[] {
  return origins.flatMap(({ sheet }) => {
    const all = referencesTo(book, book.find(sheet!)!).filter(({ cells }) => !cells.isWholeColumns);
    if (all.length === 0) return [];
    const example = `${sheet}!B:B`;
    return `The rows of ${sheet} move when its file is read again. Name whole columns, such as ${example}, instead:\n${listOf(all.map(describe))}`;
  });
}

const placeOf = ({ sheet, place }: Unwritten) => (sheet === null ? place : `${sheet}!${place}`);
const describe = (unwritten: Unwritten) => `${placeOf(unwritten)} is ${unwritten.formula}`;

function change(book: Workbook, wanted: Parsed, untouched?: Untouched): string[] {
  const { followed, mayMiss } = adopt(book, wanted.book, untouched, wanted.formatted);
  return [
    ...(followed.length > 0 ? [`Formulas around it have followed:\n${listOf(followed.map(describe))}`] : []),
    ...(mayMiss.length > 0 ? [`These begin or end beside a new row. Do they miss it?\n${listOf(mayMiss.map(describe))}`] : []),
  ];
}

function textOf(book: Workbook, origins: Origin[]): string {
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
  const texts = book.sheets.map((sheet) => {
    const lines = toCsv(sheet);
    const more = pathFor(origins, sheet.name) === undefined ? 0 : lines.length - MAX_SAMPLE;
    return more > 0 ? [...lines.slice(0, MAX_SAMPLE), `... ${more} more rows`].join("\n") : lines.join("\n");
  });
  return joinSheets(book, texts, origins);
}

const pathFor = (origins: Origin[], name: string) => origins.find(({ sheet }) => sheet === name)?.path;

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

function joinSheets({ sheets }: Workbook, texts: string[], origins: Origin[]): string {
  const paths = sheets.map(({ name }) => pathFor(origins, name));
  if (texts.length === 1 && paths[0] === undefined) return texts[0]!;
  const heading = (index: number) => sheets[index]!.name + (paths[index] === undefined ? "" : `: ${paths[index]}`);
  return texts.map((text, index) => `=== ${heading(index)} ===\n${text}`).join("\n");
}

/** `path` is the file that the sheet is filled from, which has no fields of its own. */
type SheetText = { name: string; path?: string; text: string; fields: Field[] };
type Parsed = { book: Workbook; formatted: Formatted; sheets: SheetText[]; origins: Origin[] };

/** Reads what a model has written. Throws what is wrong with the formulas. */
async function parse(text: string, sources: Sources, former?: Workbook): Promise<Parsed> {
  const sheets = sheetsIn(text, former);
  const book = new Workbook(WRITTEN, sheets.map(({ name }) => name));
  setToday(book);
  const formatted: Formatted = new Map();
  const problems: string[] = [];
  // The other sheets of the former workbook stay.
  const origins = sources.origins.filter(({ sheet }) => former?.find(sheet!) && !book.find(sheet!));
  for (const sheet of sheets.filter(({ path }) => path !== undefined)) {
    const { cells, origin } = await fill(sheet, sources, former);
    book.do(sheet.name, SheetEdit.enterMany(cells));
    origins.push(origin);
  }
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
  return { book, formatted, sheets, origins };
}

/** What a sheet gets from its file, or what it has got before if the model has left that as it was */
async function fill(
  { name, path, text }: SheetText,
  { origins, read }: Sources,
  former?: Workbook,
): Promise<{ cells: TypedCell[]; origin: Origin }> {
  if (!text) {
    const { rows, ...origin } = await read(path!);
    return { cells: cellsOf(rows, typedAsData), origin: { sheet: name, ...origin } };
  }
  const known = origins.find((origin) => origin.sheet === name && origin.path === path);
  const shown = known && former && sheetsIn(textOf(former, origins), former).find((sheet) => sheet.name === name);
  if (text !== shown?.text) {
    throw new Error(`Write nothing below the heading of ${name}. The app reads the file. For other rows, leave the path out`);
  }
  return { cells: cellsOf(fieldsOf(former!.find(name)!), typedOf), origin: known! };
}

function cellsOf(rows: string[][], type: (field: string) => string): TypedCell[] {
  return rows.flatMap((fields, row) =>
    fields.flatMap((field, column): TypedCell[] => (field ? [[new CellAddress(row, column), type(field)]] : [])),
  );
}

/** The formulas in a file from elsewhere that ExSheet can't read. They can stay, but not be written. */
function unreadIn(sheet?: Sheet): Map<string, Entry> {
  const entries = sheet?.entryAddresses.map((cell) => sheet.getEntry(cell)!) ?? [];
  return new Map(entries.filter(({ unread }) => unread).map((entry) => [entry.formula!, entry]));
}

/** The heading of a sheet can be left out if there is only one. */
function sheetsIn(text: string, former?: Workbook): SheetText[] {
  const names = former?.sheets.map(({ name }) => name) ?? [FIRST_SHEET];
  const headings = [...text.matchAll(HEADING)];
  if (headings.length === 0 && names.length === 1) {
    return [{ name: names[0]!, text, fields: fieldsIn(text, 0, text.length) }];
  }
  if (headings.length === 0 || text.slice(0, headings[0]!.index).trim()) {
    throw new Error(`Write === Name === above each sheet. There is ${names.join(", ")}`);
  }
  return headings.map(({ 0: heading, 1: name, 2: path, index }, position) => {
    const [start, end] = [index + heading.length, headings[position + 1]?.index ?? text.length];
    const own = text.slice(start, end).trimEnd();
    return { name: name!, path, text: own, fields: path === undefined ? fieldsIn(text, start, end) : [] };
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
