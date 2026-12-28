import { openCsvRecords } from "@ex-grid/data";
import { useEffect, useState } from "react";
import type { ReadCells } from "./copying.ts";
import { toTable, type Table } from "./table.ts";
import TableGrid from "./TableGrid.tsx";

type Props = {
  text: string;
  /** Whether the end is left out */
  cut: boolean;
  onSelect: (read: ReadCells) => void;
};

/** A CSV file as a grid, or as it is if it can't be read as a table */
export default function CsvView({ text, cut, onSelect }: Props) {
  /** undefined while it is being read, null if it isn't a table */
  const [table, setTable] = useState<Table | null>();

  useEffect(() => {
    let current = true;
    // Without its end, the last line isn't complete.
    const complete = cut ? text.slice(0, text.lastIndexOf("\n") + 1) : text;
    const show = (table: Table | null) => current && setTable(table);
    readCsv(complete).then(show, () => show(null));
    return () => {
      current = false;
    };
  }, [text, cut]);

  if (table === undefined) return null;
  return table ? <TableGrid table={table} onSelect={onSelect} /> : <pre>{text}</pre>;
}

async function readCsv(text: string): Promise<Table | null> {
  const reader = await openCsvRecords(new Blob([text]), { skipEmptyLines: true });
  const records: string[][] = [];
  for (let batch = await reader.read(); batch; batch = await reader.read()) {
    for (const record of batch) records.push([...record]);
  }
  const [headers, ...rows] = records;
  return headers && rows.length > 0 ? toTable(headers, rows) : null;
}
