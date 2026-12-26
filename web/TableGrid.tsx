import "@ex-grid/core/styles.css";
import type { GridColumn, GridColumnMenuSlotContext } from "@ex-grid/core";
import { ExGrid, useMenuItems } from "@ex-grid/react";
import { useMemo } from "react";
import { useLanguage, useTexts } from "./language.ts";
import { formatNumber, type Table, type TableRow } from "./table.ts";

const ROW_HEIGHT_PX = 32;
const MAX_VISIBLE_ROWS = 15;
const SCROLLBAR_PX = 16;

/** A table of a reply as a grid, to sort, filter, add up and copy to Excel */
export default function TableGrid({ table }: { table: Table }) {
  const language = useLanguage();
  const words = useTexts().grid;

  // The grid paints every row again for new columns, so make them once per table.
  const columns = useMemo(() => table.columns.map(toGridColumn), [table]);
  const visibleRows = Math.min(table.rows.length, MAX_VISIBLE_ROWS);

  return (
    <ExGrid
      rows={table.rows}
      columns={columns}
      rowHeight={ROW_HEIGHT_PX}
      viewportWidth="stretch"
      viewportHeight={(visibleRows + 1) * ROW_HEIGHT_PX + SCROLLBAR_PX}
      commandLabel={(id) => words[id]}
      locale={language}
      chrome={CHROME}
    />
  );
}

/** The built-in menu also lists what this grid can't do, such as hiding columns. This one doesn't. */
function ColumnMenu({ context }: { context: GridColumnMenuSlotContext }) {
  const item = useMenuItems(context);
  return context.commands.map(
    ({ id, enabled }, index) =>
      enabled && (
        <button key={id} type="button" className="grid-command" {...item(index)}>
          {context.label(id)}
        </button>
      ),
  );
}

const CHROME = {
  columnMenu: (context: GridColumnMenuSlotContext) => <ColumnMenu context={context} />,
};

function toGridColumn(
  { header, number }: Table["columns"][number],
  index: number,
): GridColumn<TableRow> {
  const common = { name: String(index), header };
  if (!number) {
    return { ...common, type: "text", filterUi: "valueList", value: ({ texts }) => texts[index] };
  }
  return {
    ...common,
    type: "number",
    filterUi: "condition",
    headerAlign: "right",
    value: ({ numbers }) => numbers[index],
    format: (value) => formatNumber(value as number, number),
    tone: (value) => ((value as number) < 0 ? "negative" : "none"),
  };
}
