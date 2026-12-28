import { gridCellTextMeasure } from "@ex-grid/core";
import { useMemo } from "react";
import type { ReadCells } from "./copying.ts";
import { Grid, type Column } from "./Grid.tsx";
import { useGridFont } from "./gridFont.ts";
import { useTexts } from "./language.ts";
import { formatNumber, type Table, type TableRow } from "./table.ts";

export const MAX_VISIBLE_ROWS = 15;
const MENU_BUTTON_PX = 20;

type Props = {
  table: Table;
  /** How wide a column gets at least if its texts are long, in em */
  widest?: number;
  onSelect?: (read: ReadCells) => void;
};

/** A table of a reply as a grid, to sort, filter, add up and copy */
export default function TableGrid({ table, widest, onSelect }: Props) {
  const label = useTexts().table;
  const font = useGridFont();
  const columns = useMemo(
    () => table.columns.map((_, index) => toColumn(table, index, font, widest)),
    [table, font, widest],
  );
  return (
    <Grid
      label={label}
      rows={table.rows}
      columns={columns}
      maxRows={MAX_VISIBLE_ROWS}
      onSelect={onSelect}
    />
  );
}

export function toColumn(
  { columns, rows }: Table,
  index: number,
  font: ReturnType<typeof useGridFont>,
  widest = 26,
): Column<TableRow> {
  const { header, number } = columns[index]!;
  /** How wide a cell must be to show all of a text. Headers are bold, so take that for all. */
  const measure = (text: string) => {
    const cell = gridCellTextMeasure({ font, document }, { bold: true });
    return cell.textWidthPx(text) + 2 * cell.cellHorizontalPaddingPx;
  };
  const measureCell = ({ texts, numbers }: TableRow) => {
    const value = numbers[index] ?? null;
    return measure(!number || value === null ? texts[index]! : formatNumber(value, number));
  };
  const least = Math.max(measure(header) + MENU_BUTTON_PX, ...rows.map(measureCell));
  const common = {
    name: String(index),
    header,
    // One pixel more, as this is rounded when the grid turns it back into pixels.
    least: Math.min(widest, (Math.ceil(least) + 1) / font.sizePx),
    share: 1,
  };
  if (!number) return { ...common, value: ({ texts }) => texts[index] };
  return { ...common, type: "number", value: ({ numbers }) => numbers[index], number };
}
