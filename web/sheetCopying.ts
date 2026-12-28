import {
  CellAddress,
  CellRange,
  numberFormatColourRgb,
  type CellColour,
  type NumberFormat,
  type Sheet,
} from "@ex-grid/sheet-engine";
import type { SelectionRange } from "@ex-grid/core";
import { copyTable, MOST_SELECTED, type Cells, type Copied, type SheetCell } from "./copying.ts";

/** What a sheet shows, with its colours */
export function copySheet(sheet: Sheet): Copied {
  const filled = sheet.entryAddresses;
  const rows = range(filled.map(({ row }) => row)).filter(
    (row) => !sheet.hiddenRows.has(row) && !sheet.filteredRows.has(row),
  );
  const columns = range(filled.map(({ column }) => column)).filter((column) => !sheet.hiddenColumns.has(column));
  const spanOf = ({ first, last }: CellRange) => ({
    rows: countBetween(rows, first.row, last.row),
    columns: countBetween(columns, first.column, last.column),
  });
  return copyTable(
    rows.map((row) =>
      columns.map((column) => {
        const address = new CellAddress(row, column);
        if (sheet.mergedCells.isCovered(address)) return null;
        const merged = sheet.mergedCells.at(address);
        return { ...toCell(sheet, address), ...(merged && { span: spanOf(merged) }) };
      }),
    ),
  );
}

/** Where the selected cells are and what they show. The grid counts only the rows and columns that it shows. */
export function readCells(sheet: Sheet, ranges: readonly SelectionRange[]): Cells {
  const rowAt = counting((row) => sheet.hiddenRows.has(row) || sheet.filteredRows.has(row));
  const columnAt = counting((column) => sheet.hiddenColumns.has(column));
  const places: string[] = [];
  const texts = ranges.map(({ topRow, rowCount, leftColumn, columnCount }) => {
    const first = new CellAddress(rowAt(topRow), columnAt(leftColumn));
    const last = new CellAddress(rowAt(topRow + rowCount - 1), columnAt(leftColumn + columnCount - 1));
    // With what is hidden between them, so that each line is the row that one takes it for.
    const lines = upTo(first.row, last.row).map((row) =>
      upTo(first.column, last.column).map((column) => sheet.getDisplay(new CellAddress(row, column)).text),
    );
    const place = `${sheet.name}!${new CellRange(first, last)}`;
    places.push(place);
    return [place, ...lines.map((texts) => texts.join("\t"))].join("\n").trimEnd();
  });
  return { text: texts.join("\n"), name: places.join(", ") };
}

const upTo = (first: number, last: number) =>
  Array.from({ length: Math.min(last - first + 1, MOST_SELECTED) }, (_, index) => first + index);

/** Finds the place of what is shown at a position, if some places are left out. */
function counting(isLeftOut: (place: number) => boolean) {
  return (position: number) => {
    let place = -1;
    for (let left = position; left >= 0; left--) {
      do place++;
      while (isLeftOut(place));
    }
    return place;
  };
}

function toCell(sheet: Sheet, address: CellAddress): SheetCell {
  const { text, isNumber, alignment, colour } = sheet.getDisplay(address);
  const { font, fill, numberFormat } = sheet.getShownFormat(address);
  const color = colour ? toHex(numberFormatColourRgb(colour)) : colorOf(font.colour);
  const styles = [
    alignment !== "left" && `text-align:${alignment}`,
    font.bold && "font-weight:bold",
    font.italic && "font-style:italic",
    font.underline && "text-decoration:underline",
    color && `color:${color}`,
    fill.colour && `background:${colorOf(fill.colour)}`,
  ];
  return {
    text,
    value: isNumber ? sheet.getValue(address)!.number : null,
    ...(!numberFormat.isGeneral && { format: { kind: kindOf(numberFormat), code: numberFormat.code } }),
    style: styles.filter(Boolean).join(";"),
  };
}

const kindOf = (format: NumberFormat) => (format.isDate ? "date" : format.isPercent ? "percent" : "number");
const colorOf = (colour: CellColour) => (colour.isAutomatic ? null : toHex(colour.rgb));
const toHex = (rgb: number) => `#${rgb.toString(16).padStart(6, "0")}`;

const countBetween = (places: number[], first: number, last: number) =>
  places.filter((place) => place >= first && place <= last).length;

/** From the first to the last of them */
function range(places: number[]): number[] {
  if (places.length === 0) return [];
  // Without spreading them, because a sheet can have more than a call takes.
  const first = places.reduce((a, b) => Math.min(a, b));
  const last = places.reduce((a, b) => Math.max(a, b));
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}
