import {
  CellAddress,
  numberFormatColourRgb,
  type CellColour,
  type CellRange,
  type NumberFormat,
  type Sheet,
} from "@ex-grid/sheet-engine";
import { copyTable, type Copied, type SheetCell } from "./copying.ts";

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
