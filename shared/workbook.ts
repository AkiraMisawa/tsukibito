import {
  CellAddress,
  CellRange,
  Culture,
  formulaReferences,
  readConstant,
  SheetEdit,
  Workbook,
  type EntryOfCell,
  type NumberFormat,
  type Sheet,
  type WorkbookDocument,
} from "@ex-grid/sheet-engine";
import type { NotCarried, NotCarriedKind, OpenReport } from "@ex-grid/sheet-xlsx";
import { diffArrays } from "diff";

/** How the fields below are written, whatever the language of the user is */
export const WRITTEN = Culture.of("en-US");
/** The days between the first ones of Excel and of JavaScript */
const DAYS_TO_1970 = 25_569;
/** Excel's dates before this are off by a day, because it knows a 29 February 1900. */
const FIRST_SAFE_DAY = 61;

/** 11/12/2026 is in December for some and in November for others. All of these stay text, so that a column has one kind. */
const SOME_DAY = /^\s*\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2})\b/;

/** With more differences than this, rows are compared one after the other. Finding them takes the square of it */
const MOST_CHANGES = 1000;

/** What ExSheet names, too, although it is in the file again once that is saved */
const KEPT: NotCarriedKind[] = ["numberFormat", "tableStyles", "themeColours"];

/** What differs between two versions of a workbook */
export type WorkbookChange = {
  sheet: string;
  kind: "cell" | "row" | "column" | "sheet";
  /** Such as B2, 4 or C, where it is in the newer version. For what is gone, where it was. Empty for a sheet */
  place: string;
  /** What was in it. null if it is new */
  before: string | null;
  /** What is in it. null if it is gone */
  after: string | null;
};

/** Opens a workbook with the date of today, without which TODAY() has no result. */
export function openWorkbook(document: WorkbookDocument): Workbook {
  const book = Workbook.open(document);
  setToday(book);
  return book;
}

/** What a file from elsewhere has that the app can't keep */
export const lostOf = ({ notCarried }: OpenReport): NotCarried[] =>
  notCarried.filter(({ kind }) => !KEPT.includes(kind));

export function setToday(book: Workbook): void {
  const now = new Date();
  book.setToday({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });
}

/**
 * What a sheet holds, by row, as text that means the same when it is read again: formulas as they
 * are, numbers with all their digits, dates like 2026-12-28.
 */
export function fieldsOf(sheet: Sheet): string[][] {
  const rows: string[][] = [];
  for (const address of sheet.entryAddresses) {
    const { row, column } = address;
    while (rows.length <= row) rows.push([]);
    const fields = rows[row]!;
    while (fields.length < column) fields.push("");
    fields[column] = fieldOf(sheet, address);
  }
  return rows;
}

function fieldOf(sheet: Sheet, address: CellAddress): string {
  const { formula, constant } = sheet.getEntry(address)!;
  if (formula !== undefined) return formula;
  if (constant!.kind === "text") {
    const { text } = constant!;
    return meansMore(text) ? `'${text}` : text;
  }
  return constant!.kind === "number" ? numberOf(sheet, address, constant!.number) : constant!.toString();
}

/** With all its digits, and a date like 2026-12-28 */
function numberOf(sheet: Sheet, address: CellAddress, number: number): string {
  if (!sheet.getNumberFormat(address).isDate || (number >= 1 && number < FIRST_SAFE_DAY)) return String(number);
  const seconds = Math.round((number - DAYS_TO_1970) * 86_400);
  const [day, time] = new Date(seconds * 1000).toISOString().slice(0, 19).split("T");
  if (number < 1) return time!;
  return time === "00:00:00" ? day! : `${day} ${time}`;
}

/** What the cells of a sheet come to, by row: as they show it, or `exact` with all digits */
export function resultsOf(sheet: Sheet, exact: boolean): string[][] {
  const rows: string[][] = [];
  for (const address of sheet.valueAddresses) {
    const value = sheet.getValue(address)!;
    const { text, cannotShow } = sheet.getDisplay(address);
    const row = (rows[address.row] ??= []);
    if (exact && value.kind === "number") row[address.column] = numberOf(sheet, address, value.number);
    else row[address.column] = cannotShow ? "####" : text;
  }
  // All as long as the longest, with texts for the cells that are empty
  const width = rows.reduce((longest, row) => Math.max(longest, row.length), 0);
  return Array.from(rows, (row = []) => Array.from({ length: width }, (_, column) => row[column] ?? ""));
}

/** How each column of a sheet shows its numbers, in the code of spreadsheets, if all of them are shown the same way */
export function formatsOf(sheet: Sheet): (string | undefined)[] {
  const codes: Set<string>[] = [];
  for (const address of sheet.valueAddresses) {
    if (sheet.getValue(address)!.kind !== "number") continue;
    (codes[address.column] ??= new Set()).add(sheet.getNumberFormat(address).code);
  }
  return Array.from(codes, (all = new Set()) => (all.size === 1 ? [...all][0] : undefined));
}

/** What to type into a cell so that it holds a field, and nothing gets lost, such as the zeros of 00118 */
export function typedOf(field: string): string {
  if (isFormula(field)) return field;
  if (field.startsWith("'") && meansMore(field.slice(1))) return field;
  const { value } = readConstant(field, WRITTEN);
  return value.kind === "text" ? `'${value.text}` : field;
}

/** The same for a field of a file, in which nothing is a formula */
export function typedAsData(field: string): string {
  const isText = isFormula(field) || SOME_DAY.test(field) || readConstant(field, WRITTEN).value.kind === "text";
  return isText ? `'${field}` : field;
}

export const isFormula = (field: string) => /^=./.test(field);

/** Whether a text would be read as something else */
function meansMore(text: string): boolean {
  if (text.startsWith("'")) return meansMore(text.slice(1));
  return isFormula(text) || readConstant(text, WRITTEN).value.kind !== "text";
}

/** Whether a row names the columns of those below it */
export function isHeader(rows: string[][], index: number): boolean {
  const isText = (field: string) => !isFormula(field) && !meansMore(field);
  const filled = (row: string[] = []) => row.filter(Boolean);
  const header = filled(rows[index]);
  return header.length > 1 && header.every(isText) && !filled(rows[index + 1]).every(isText);
}

/** What a text leaves as it was, for each sheet that it is about */
export type Untouched = Map<string, { cells: Set<string>; rowsAbove: number; rowsBelow: number }>;
/** The places of the formulas whose number format somebody has written, by sheet */
export type Formatted = Map<string, Set<string>>;
/** An untouched formula, as it is now. A name of the workbook that stands for something is in no sheet */
export type Unwritten = { sheet: string | null; place: string; formula: string };
/** What a formula names in a sheet, and whether as a range such as B2:B2 */
type Reference = Unwritten & { cells: CellRange; isRange: boolean };

export type Adopted = {
  changes: WorkbookChange[];
  /** Formulas that have changed because their row or something that they name has moved */
  followed: Unwritten[];
  /** Untouched formulas with a range right above or below a new row, such as a sum that may have to include it */
  mayMiss: Unwritten[];
};

/**
 * Changes a workbook until its sheets hold what those of another one hold. The rest stays, such as
 * colours, the widths of columns, and sheets that the other one doesn't have. Untouched formulas
 * follow the rows and columns that move, as in Excel.
 */
export function adopt(
  book: Workbook,
  wanted: Workbook,
  untouched: Untouched = new Map(),
  formatted: Formatted = new Map(),
): Adopted {
  const added = wanted.sheets.filter(({ name }) => !book.find(name));
  // Before the others are changed, because their formulas can name them.
  for (const { name } of added) book.do(book.sheets.at(-1)!.name, SheetEdit.insertSheet(name));
  const adoptions = wanted.sheets.map((sheet) => new Adoption(book, sheet, untouched.get(sheet.name), formatted.get(sheet.name)));
  // Moving something in one sheet changes formulas in all of them.
  for (const adoption of adoptions) adoption.move();
  for (const adoption of adoptions) adoption.fill();
  const changes = adoptions.flatMap(({ wanted: { name }, changes }): WorkbookChange[] =>
    added.some((sheet) => sheet.name === name)
      ? [{ sheet: name, kind: "sheet", place: "", before: null, after: "" }]
      : changes,
  );
  /** Whoever has written a formula has decided where it ends. */
  const isUnwritten = ({ sheet, place }: Unwritten) => {
    if (sheet === null || !wanted.find(sheet)) return true;
    return untouched.get(sheet)?.cells.has(place) ?? false;
  };
  return {
    changes,
    followed: adoptions.flatMap(({ followed }) => followed),
    mayMiss: adoptions.flatMap((adoption) => adoption.findBesideNew().filter(isUnwritten)),
  };
}

/** What the formulas and names of a workbook name in one of its sheets */
export function referencesTo(book: Workbook, target: Sheet): Reference[] {
  const inSheet = (formula: string, isOwn: boolean, about: Omit<Unwritten, "formula">) =>
    formulaReferences(formula, target.name).flatMap(({ start, length, cells }): Reference[] => {
      const written = formula.slice(start, start + length);
      // Without the name of a sheet, it is the one that the formula is in.
      if (!cells || !(isOwn || written.includes("!"))) return [];
      return [{ ...about, formula, cells, isRange: written.includes(":") }];
    });
  return [
    ...book.sheets.flatMap((sheet) =>
      sheet.entryAddresses.flatMap((cell) => {
        const { formula } = sheet.getEntry(cell)!;
        if (formula === undefined) return [];
        return inSheet(formula, sheet === target, { sheet: sheet.name, place: cell.toString() });
      }),
    ),
    ...book.names.flatMap(({ name, refersTo }) => inSheet(refersTo, false, { sheet: null, place: name })),
  ];
}

/** What makes the newer one of two workbooks out of the older one */
export function compareWorkbooks(before: WorkbookDocument, after: WorkbookDocument): WorkbookChange[] {
  const [book, wanted] = [openWorkbook(before), openWorkbook(after)];
  for (const { name } of book.sheets) book.unprotect(name);
  const gone = book.sheets.filter(({ name }) => !wanted.find(name));
  return [
    ...adopt(book, wanted).changes,
    ...gone.map(({ name }) => ({ sheet: name, kind: "sheet" as const, place: "", before: "", after: null })),
  ];
}

/** Changes one sheet as `adopt` says. */
class Adoption {
  readonly wanted: Sheet;
  readonly changes: WorkbookChange[] = [];
  readonly followed: Unwritten[] = [];
  readonly #book: Workbook;
  readonly #sheet: Sheet;
  readonly #fields: string[][];
  readonly #untouched: { cells: Set<string>; rowsAbove: number; rowsBelow: number };
  readonly #formatted: Set<string>;
  /** What it held at first */
  readonly #former: string[][];
  /** The numbers of the rows above new ones, as they are written in formulas */
  readonly #aboveNew = new Set<number>();
  /** The same for those below */
  readonly #belowNew = new Set<number>();
  /** Why rows or columns could not move, such as in a protected sheet */
  #refusal: string | undefined;
  /** Where each row and column was at first. null for a new one */
  readonly #origins: Record<"row" | "column", (number | null)[]> = { row: [], column: [] };

  constructor(
    book: Workbook,
    wanted: Sheet,
    untouched = { cells: new Set<string>(), rowsAbove: 0, rowsBelow: 0 },
    formatted = new Set<string>(),
  ) {
    this.#book = book;
    this.#sheet = book.find(wanted.name)!;
    this.wanted = wanted;
    this.#fields = fieldsOf(wanted);
    this.#untouched = untouched;
    this.#formatted = formatted;
    this.#former = fieldsOf(this.#sheet);
  }

  /** Brings what stays to its place, so that it keeps its look and formulas follow it. */
  move(): void {
    this.#move("column", transpose(this.#former), transpose(this.#fields));
    this.#move("row", fieldsOf(this.#sheet), this.#fields);
  }

  /** Deletes and inserts rows or columns, where the sheet allows it. */
  #move(kind: "row" | "column", before: string[][], after: string[][]): void {
    const isRow = kind === "row";
    const nameOf = (index: number) => (isRow ? String(index + 1) : CellAddress.columnName(index));
    const [remove, insert] = isRow
      ? [SheetEdit.deleteRows, SheetEdit.insertRows]
      : [SheetEdit.deleteColumns, SheetEdit.insertColumns];
    const origins = this.#origins[kind];
    let old = 0;
    const stay = (count: number) => {
      for (const end = old + count; old < end; old++) origins.push(old);
    };
    for (const { gone, come, same } of isRow ? this.#alignRows(before, after) : this.#alignColumns(before, after)) {
      // What comes instead of something else is the same one with another content.
      const changed = Math.min(gone, come);
      stay(changed);
      const now = origins.length;
      if (gone > changed && !this.#try(remove(now, gone - changed))) break;
      for (const end = old + gone - changed; old < end; old++) {
        this.#note(kind, nameOf(old), contentOf(before[old]!), null);
      }
      if (come > changed) {
        if (!this.#try(insert(now, come - changed))) break;
        if (isRow) {
          this.#aboveNew.add(now);
          this.#belowNew.add(now + come - changed + 1);
        }
        if (isRow && now > 0 && isHeader(after, now - 1)) this.#lookLikeBelow(now, come - changed);
      }
      for (let index = now; index < now + come - changed; index++) {
        origins.push(null);
        this.#note(kind, nameOf(index), null, contentOf(after[index]!));
      }
      stay(same);
    }
    stay(Math.max(0, before.length - old));
  }

  /** Untouched rows need no search for where they are now. */
  #alignRows(before: string[][], after: string[][]): Step[] {
    const { rowsAbove, rowsBelow } = this.#untouched;
    const between = (rows: string[][]) => rows.slice(rowsAbove, Math.max(rowsAbove, rows.length - rowsBelow));
    const untouched = (same: number) => ({ gone: 0, come: 0, same });
    return [
      untouched(rowsAbove),
      ...align(...namesOfRows(between(before), between(after))),
      untouched(rowsBelow),
    ];
  }

  /** An untouched row says that every column is where it was. */
  #alignColumns(before: string[][], after: string[][]): Step[] {
    const { rowsAbove, rowsBelow } = this.#untouched;
    return rowsAbove + rowsBelow > 0 ? [] : align(before.map(nameIn), after.map(nameIn));
  }

  /** New rows look like the one above. Below a header, that would be wrong. */
  #lookLikeBelow(row: number, count: number): void {
    const last = Math.max(...fieldsOf(this.#sheet).map(({ length }) => length)) - 1;
    const below = new CellAddress(row + count, last);
    const target = new CellRange(new CellAddress(row, 0), below);
    this.#try(SheetEdit.fillCopy(new CellRange(new CellAddress(row + count, 0), below), target, "up"));
  }

  /** Puts everything that differs into its cell. */
  fill(): void {
    const wanted = this.#fields;
    const now = fieldsOf(this.#sheet);
    const entries: EntryOfCell[] = [];
    const formats = new Map<string, { format: NumberFormat; cells: CellAddress[] }>();
    const show = (cell: CellAddress, format: NumberFormat) => {
      if (!formats.has(format.code)) formats.set(format.code, { format, cells: [] });
      formats.get(format.code)!.cells.push(cell);
    };
    for (let row = 0; row < Math.max(now.length, wanted.length); row++) {
      const [old = [], next = []] = [now[row], wanted[row]];
      for (let column = 0; column < Math.max(old.length, next.length); column++) {
        const [before = "", after = ""] = [old[column], next[column]];
        if (before === after) continue;
        const cell = new CellAddress(row, column);
        const [formerRow, formerColumn] = [this.#origins.row[row], this.#origins.column[column]];
        const place = cell.toString();
        if (isFormula(after) && this.#untouched.cells.has(place)) {
          if (this.#former[formerRow ?? -1]?.[formerColumn ?? -1] !== after) {
            throw new Error(this.#refusal ?? `The app can't tell what has become of ${place}. Write the whole file`);
          }
          this.followed.push({ sheet: this.#sheet.name, place, formula: before });
          continue;
        }
        entries.push([cell, this.wanted.getEntry(cell)]);
        // A new row or column says itself what is in it.
        if (formerRow !== null && formerColumn !== null) this.#note("cell", place, before, after);
        const format = this.wanted.getNumberFormat(cell);
        const own = this.#sheet.getNumberFormat(cell);
        const isAlike = own.isGeneral ? format.isGeneral : own.isDate === format.isDate;
        if (!isAlike && !this.#formatted.has(place)) show(cell, format);
      }
    }
    for (const place of this.#formatted) {
      const cell = CellAddress.parse(place);
      const format = this.wanted.getNumberFormat(cell);
      if (this.#sheet.getNumberFormat(cell).code !== format.code) show(cell, format);
    }
    if (entries.length > 0) this.#do(SheetEdit.setEntries(entries));
    for (const { format, cells } of formats.values()) this.#do(SheetEdit.setNumberFormatOf(cells, format));
  }

  findBesideNew(): Unwritten[] {
    if (this.#aboveNew.size === 0) return [];
    const beside = referencesTo(this.#book, this.#sheet).filter(
      ({ cells: { first, last }, isRange }) =>
        isRange && (this.#aboveNew.has(last.row + 1) || this.#belowNew.has(first.row + 1)),
    );
    const found = beside.map(({ sheet, place, formula }) => ({ sheet, place, formula }));
    return [...new Map(found.map((each) => [`${each.sheet}!${each.place}`, each])).values()];
  }

  #do(edit: SheetEdit): void {
    this.#book.do(this.#sheet.name, edit);
  }

  #try(edit: SheetEdit): boolean {
    const refusal = this.#book.check(this.#sheet.name, edit);
    this.#refusal ??= refusal?.message;
    if (refusal) return false;
    this.#do(edit);
    return true;
  }

  #note(kind: WorkbookChange["kind"], place: string, before: string | null, after: string | null): void {
    this.changes.push({ sheet: this.#sheet.name, kind, place, before, after });
  }
}

/** What changes, and how much stays the same after it */
type Step = { gone: number; come: number; same: number };

/** How a list becomes another one. Nothing if there is too much to find */
function align(before: string[], after: string[]): Step[] {
  const steps: Step[] = [{ gone: 0, come: 0, same: 0 }];
  for (const { count, added, removed } of diffArrays(before, after, { maxEditLength: MOST_CHANGES }) ?? []) {
    if ((added || removed) && steps.at(-1)!.same > 0) steps.push({ gone: 0, come: 0, same: 0 });
    steps.at(-1)![added ? "come" : removed ? "gone" : "same"] += count;
  }
  return steps;
}

/** What stands above a column, or first in a row. Formulas change when something moves. */
const nameIn = (fields: string[]) => fields.find((field) => field && !isFormula(field)) ?? "";

/** What tells rows apart: their names, or all of them where several have the same */
function namesOfRows(before: string[][], after: string[][]): [string[], string[]] {
  const isRepeated = [before, after].map((rows) => {
    const names = rows.map(nameIn);
    return new Set(names.filter((name, index) => names.indexOf(name) !== index));
  });
  const keyOf = (fields: string[]) => {
    const name = nameIn(fields);
    if (name && !isRepeated.some((names) => names.has(name))) return name;
    return fields.map((field) => (isFormula(field) ? "=" : field)).join("\n").trimEnd();
  };
  return [before.map(keyOf), after.map(keyOf)];
}

const contentOf = (fields: string[]) => fields.filter(Boolean).join(", ");

function transpose(rows: string[][]): string[][] {
  const width = Math.max(0, ...rows.map(({ length }) => length));
  return Array.from({ length: width }, (_, column) => rows.map((row) => row[column] ?? ""));
}
