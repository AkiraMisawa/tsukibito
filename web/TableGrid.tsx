import { gridCellTextMeasure } from "@ex-grid/core";
import { use, useMemo } from "react";
import { useAppearance, type Appearance } from "./appearance.ts";
import { Grid, type Column } from "./Grid.tsx";
import { useTexts } from "./language.ts";
import { formatNumber, type Table, type TableRow } from "./table.ts";

const MAX_VISIBLE_ROWS = 15;
const MENU_BUTTON_PX = 20;
const MAX_WIDTH = 26;

/** The widths of the columns are measured in the font, so the first table waits for both weights. */
const loading = new Map<string, Promise<unknown>>();
function load(font: string): Promise<unknown> {
  const weights = ["normal", "bold"].map((weight) => document.fonts.load(`${weight} 1em ${font}`));
  const loaded = loading.get(font) ?? Promise.all(weights).catch(() => {});
  loading.set(font, loaded);
  return loaded;
}

/** A table of a reply as a grid, to sort, filter, add up and copy to Excel */
export default function TableGrid({ table }: { table: Table }) {
  const label = useTexts().table;
  const appearance = useAppearance();
  use(load(appearance.font));
  const columns = useMemo(
    () => table.columns.map((_, index) => toColumn(table, index, appearance)),
    [table, appearance],
  );
  return <Grid label={label} rows={table.rows} columns={columns} maxRows={MAX_VISIBLE_ROWS} />;
}

function toColumn(
  { columns, rows }: Table,
  index: number,
  { font, fontSize }: Appearance,
): Column<TableRow> {
  const { header, number } = columns[index]!;
  /** How wide a cell must be to show all of a text. Headers are bold, so take that for all. */
  const measure = (text: string) => {
    const own = { family: font, sizePx: fontSize };
    const cell = gridCellTextMeasure({ font: own, document }, { bold: true });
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
    least: Math.min(MAX_WIDTH, (Math.ceil(least) + 1) / fontSize),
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
