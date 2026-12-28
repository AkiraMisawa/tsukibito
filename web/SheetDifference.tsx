import { openXlsxWorkbook } from "@ex-grid/sheet-xlsx";
import { useEffect, useMemo, useState } from "react";
import { compareWorkbooks, WRITTEN, type WorkbookChange } from "../shared/workbook.ts";
import { fetchSpreadsheet } from "./api.ts";
import { Grid, type Column } from "./Grid.tsx";
import { useTexts } from "./language.ts";

const MAX_VISIBLE_ROWS = 25;

type Props = {
  project: string;
  file: string;
  /** It is compared with the one before. */
  version: number;
  /** When it was saved */
  updatedAt: string;
};

type Difference = {
  changes: WorkbookChange[];
  /** Whether there is more than one sheet */
  several: boolean;
};

/** What somebody has changed in a spreadsheet, cell by cell */
export default function SheetDifference({ project, file, version, updatedAt }: Props) {
  const texts = useTexts().project;
  /** null if one of the versions can't be read */
  const [difference, setDifference] = useState<Difference | null>();
  const several = difference?.several ?? false;

  useEffect(() => {
    let current = true;
    const show = (difference: Difference | null) => current && setDifference(difference);
    compare(project, file, version).then(show, () => show(null));
    return () => {
      current = false;
    };
  }, [project, file, version, updatedAt]);

  const columns = useMemo(() => {
    const { places, none, columns } = texts.sheet;
    const contentOf = ({ kind, sheet }: WorkbookChange, content: string | null) =>
      kind === "sheet" && content !== null ? sheet : (content ?? none);
    const all: Column<WorkbookChange>[] = [
      { name: "sheet", header: columns.sheet, value: ({ sheet }) => sheet, least: 7, share: 1 },
      { name: "place", header: columns.place, value: ({ kind, place }) => places[kind](place), least: 7 },
      { name: "before", header: columns.before, value: (change) => contentOf(change, change.before), least: 9, share: 2 },
      { name: "after", header: columns.after, value: (change) => contentOf(change, change.after), least: 9, share: 2 },
    ];
    return several ? all : all.slice(1);
  }, [texts, several]);

  if (difference === undefined) return null;
  if (difference === null) return <p>{texts.notComparable}</p>;
  if (difference.changes.length === 0) return <p>{texts.sheet.same}</p>;
  return (
    <Grid label={texts.compare} rows={difference.changes} columns={columns} maxRows={MAX_VISIBLE_ROWS} />
  );
}

async function compare(project: string, file: string, version: number): Promise<Difference> {
  const read = async (version: number) => {
    const { bytes } = await fetchSpreadsheet(project, file, version);
    return (await openXlsxWorkbook(bytes, WRITTEN)).document;
  };
  const [before, after] = await Promise.all([read(version - 1), read(version)]);
  const several = before.sheets.length > 1 || after.sheets.length > 1;
  return { changes: compareWorkbooks(before, after), several };
}
