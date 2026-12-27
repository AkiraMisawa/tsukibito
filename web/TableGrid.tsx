import { gridCellTextMeasure } from "@ex-grid/core";
import { useMemo } from "react";
import { Grid, GRID_FONT, type Column } from "./Grid.tsx";
import { useTexts } from "./language.ts";
import { formatNumber, type Table, type TableRow } from "./table.ts";

const MAX_VISIBLE_ROWS = 15;
const MENU_BUTTON_PX = 20;
const MAX_WIDTH_PX = 360;

// The widths of the columns are measured in this font, so wait for it before the first table.
await document.fonts.load(`${GRID_FONT.sizePx}px ${GRID_FONT.family}`).catch(() => {});

/** A table of a reply as a grid, to sort, filter, add up and copy to Excel */
export default function TableGrid({ table }: { table: Table }) {
  const label = useTexts().table;
  const columns = useMemo(() => table.columns.map((_, index) => toColumn(table, index)), [table]);
  return <Grid label={label} rows={table.rows} columns={columns} maxRows={MAX_VISIBLE_ROWS} />;
}

function toColumn({ columns, rows }: Table, index: number): Column<TableRow> {
  const { header, number } = columns[index]!;
  const measureCell = ({ texts, numbers }: TableRow) => {
    const value = numbers[index] ?? null;
    return measure(!number || value === null ? texts[index]! : formatNumber(value, number));
  };
  const least = Math.max(measure(header) + MENU_BUTTON_PX, ...rows.map(measureCell));
  const common = {
    name: String(index),
    header,
    least: Math.min(MAX_WIDTH_PX, Math.ceil(least)),
    share: 1,
  };
  if (!number) return { ...common, value: ({ texts }) => texts[index] };
  return {
    ...common,
    type: "number",
    value: ({ numbers }) => numbers[index],
    format: (value) => formatNumber(value as number, number),
  };
}

/** How wide a cell must be for the grid to show all of a text. Headers are bold, so take that for all. */
function measure(text: string): number {
  const cell = gridCellTextMeasure({ font: GRID_FONT, document }, { bold: true });
  return cell.textWidthPx(text) + 2 * cell.cellHorizontalPaddingPx;
}
