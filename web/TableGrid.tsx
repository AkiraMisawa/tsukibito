import { useMemo } from "react";
import { Grid, GRID_FONT, type Column } from "./Grid.tsx";
import { useTexts } from "./language.ts";
import { formatNumber, type Table, type TableRow } from "./table.ts";

const MAX_VISIBLE_ROWS = 15;
const CELL_PADDING_PX = 20;
const MENU_BUTTON_PX = 20;
const MAX_WIDTH_PX = 360;

/** A table of a reply as a grid, to sort, filter, add up and copy to Excel */
export default function TableGrid({ table }: { table: Table }) {
  const label = useTexts().grid.grid!;
  const columns = useMemo(() => table.columns.map((_, index) => toColumn(table, index)), [table]);
  return <Grid label={label} rows={table.rows} columns={columns} maxRows={MAX_VISIBLE_ROWS} />;
}

function toColumn({ columns, rows }: Table, index: number): Column<TableRow> {
  const { header, number } = columns[index]!;
  const measureCell = ({ texts, numbers }: TableRow) => {
    const value = numbers[index] ?? null;
    if (!number || value === null) return measure(texts[index]!);
    // The grid shows ##### as soon as its estimate is too wide, so take the widest characters.
    return measure(formatNumber(value, number).replace(/\d/g, "0").replace(/[^\d.,]/g, "W"));
  };
  const least = Math.max(measure(header) + MENU_BUTTON_PX, ...rows.map(measureCell));
  const common = {
    name: String(index),
    header,
    least: Math.min(MAX_WIDTH_PX, Math.ceil(least) + CELL_PADDING_PX),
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

const canvas = document.createElement("canvas").getContext("2d")!;

/** How wide a text is in the grid. Headers are bold, so take that for all. */
function measure(text: string): number {
  canvas.font = `600 ${GRID_FONT.sizePx}px ${GRID_FONT.family}`;
  return canvas.measureText(text).width;
}
