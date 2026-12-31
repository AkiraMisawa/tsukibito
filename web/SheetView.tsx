import "@ex-grid/core/styles.css";
import "@ex-grid/sheet/styles.css";
import { japaneseGridWords } from "@ex-grid/core";
import { Workbook, type WorkbookDocument } from "@ex-grid/sheet-engine";
import { ExSheet, type ExSheetApi } from "@ex-grid/sheet-react";
import { openXlsxWorkbook, XlsxOpenError, type NotCarriedKind } from "@ex-grid/sheet-xlsx";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { explain, type Problem } from "../shared/problems.ts";
import type { Texts } from "../shared/locales/index.ts";
import { lostOf } from "../shared/workbook.ts";
import { fetchFileVersions, fetchSpreadsheet, saveSpreadsheet, toProblem } from "./api.ts";
import { ownCopies, type ReadCells } from "./copying.ts";
import { useGridFont } from "./gridFont.ts";
import { useLanguage, useTexts } from "./language.ts";
import { Origins } from "./Origins.tsx";
import { useSelect } from "./pointing.ts";
import { copySheet, readCells } from "./sheetCopying.ts";
import { SheetSaver } from "./sheetSaver.ts";

type Props = {
  project: string;
  file: string;
  /** The number of an earlier version, which is only shown */
  earlier: number | null;
  /** When the version was saved, as far as the list knows */
  updatedAt: string;
  /** Whether some of its sheets were filled from files, or all of it is a copy */
  hasOrigins: boolean;
  /** The times of what the user has saved for as long as the file is open. More is added here */
  own: Set<string>;
  onSelect: (read: ReadCells) => void;
  /** Loads the list of the files again. */
  onChange: () => Promise<void>;
  onError: (error: unknown) => void;
};

type Part = keyof Texts["project"]["sheet"]["parts"];
type Opened = {
  document: WorkbookDocument;
  /** What of the file is neither shown nor kept */
  lost: Part[];
};

/** What the user cares about in a file, by what can't be read of it. All others are details of the look. */
const PARTS: Partial<Record<NotCarriedKind, Part>> = {
  picturesAndCharts: "charts",
  chartSheet: "charts",
  slicers: "charts",
  pivotTables: "pivots",
  excelTable: "names",
  definedName: "names",
  hyperlinks: "links",
  externalLinks: "links",
  dataConnections: "links",
  conditionalFormatting: "rules",
  dataValidation: "rules",
  autoFilter: "rules",
  autoFilterCriterion: "rules",
  protection: "rules",
  notesAndComments: "comments",
  macros: "macros",
};

/** Folders in the files of a project are from the user, and the app doesn't write there. */
const isWritable = (file: string) => file.split("/").length === 2;

/** A spreadsheet to work with. What the user changes is saved at once. */
export default function SheetView(props: Props) {
  const { project, file, earlier, updatedAt, hasOrigins, own, onChange, onError } = props;
  const onSelect = useSelect(props.onSelect)!;
  const allTexts = useTexts();
  const texts = allTexts.project.sheet;
  const isJapanese = useLanguage() === "ja";
  const font = useGridFont();
  /** null if it can't be read */
  const [opened, setOpened] = useState<Opened | null>();
  /** Why the last changes are not saved */
  const [problem, setProblem] = useState<Problem | null>(null);
  /** Whether a cell is being typed in */
  const [editing, setEditing] = useState(false);
  /** The names of the sheets that there are now */
  const [names, setNames] = useState<string[]>([]);
  const [saver] = useState(() => new SheetSaver(send));
  /** The times of what is on the screen, or was before the user has changed it */
  const [seen] = useState(() => new Set<string>());
  const frame = useRef<HTMLDivElement>(null);
  const sheet = useRef<ExSheetApi>(null);
  const editable = earlier === null && isWritable(file);
  // If this fails once, the list looks again soon.
  const onSaved = () => void onChange().catch(() => {});

  async function send(bytes: Blob, from: string) {
    const saved = await saveSpreadsheet(project, file, bytes, from, own.has(from));
    own.add(saved.updatedAt);
    seen.add(saved.updatedAt);
    return saved;
  }

  async function open() {
    const { bytes, updatedAt: savedAt } = await fetchSpreadsheet(project, file, earlier);
    const read = await openXlsxWorkbook(bytes, isJapanese ? "ja-JP" : "en-US").catch((error) => {
      if (error instanceof XlsxOpenError) return null;
      throw error;
    });
    // Then saving finds out that there is something else.
    if (isInUse()) return;
    seen.add(updatedAt).add(savedAt);
    if (!read) return setOpened(null);
    const { document, report } = read;
    saver.start(document, savedAt);
    const lost = lostOf(report).map(({ kind }) => PARTS[kind] ?? "look");
    if (report.unreadCells.length > 0) lost.unshift("formulas");
    setNames(namesIn(document));
    setOpened({ document: editable ? document : protect(document), lost: [...new Set(lost)] });
  }

  const isInUse = () => saver.isBusy || sheet.current?.isEditing;

  useEffect(() => {
    if (!seen.has(updatedAt) && !isInUse()) open().catch(onError);
  }, [updatedAt, editing]);

  useEffect(() => {
    saver.listener = {
      onSaved: () => {
        setProblem(null);
        onSaved();
      },
      onError: (error) => {
        setProblem(toProblem(error));
        // Somebody else may have saved something.
        onSaved();
      },
    };
    // Goes on saving after the user has left.
    return () => {
      saver.listener = { onSaved, onError };
    };
  });

  // When the sheet goes away, so does its selection.
  useEffect(() => () => onSelect(null), []);

  useLayoutEffect(() => {
    if (opened) ownCopies.set(frame.current!, () => copySheet(sheet.current!.workbook.shown));
  });

  async function keepMine() {
    const [newest] = await fetchFileVersions(project, file);
    saver.updatedAt = newest!.updatedAt;
    saver.save();
  }

  async function takeTheirs() {
    saver.forget();
    await open();
    setProblem(null);
  }

  function renderProblem(problem: Problem) {
    const choices =
      problem.code === "note-changed"
        ? [
            { label: texts.keepMine, choose: keepMine },
            { label: texts.takeTheirs, choose: takeTheirs },
          ]
        : [{ label: texts.saveAgain, choose: async () => saver.save() }];
    return (
      <div className="notice error" role="alert">
        {problem.code === "note-changed" ? texts.conflict : explain(allTexts, problem)}
        <div className="choices">
          {choices.map(({ label, choose }) => (
            <button key={label} type="button" onClick={() => void choose().catch(onError)}>
              {label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (opened === undefined) return null;
  if (opened === null) return <p>{allTexts.project.notText}</p>;
  const { document, lost } = opened;
  return (
    <>
      {problem && renderProblem(problem)}
      {earlier === null && hasOrigins && (
        <Origins project={project} file={file} sheets={names} settle={() => saver.settle()} onRead={onChange} />
      )}
      {lost.length > 0 && (
        <p className="notice">{texts.lost(lost.map((part) => texts.parts[part]).join(", "), editable)}</p>
      )}
      <div className="sheet-frame" ref={frame}>
        <ExSheet
          ref={sheet}
          document={document}
          japanese={isJapanese}
          commandLabel={isJapanese ? japaneseGridWords : undefined}
          ariaLabel={file}
          font={font}
          showToolbar={editable}
          allowSheetProtection={editable}
          viewportWidth="stretch"
          viewportHeight="stretch"
          onEditingChanged={setEditing}
          onSelectionChanged={({ ranges, isEmpty }) =>
            onSelect(isEmpty ? null : () => readCells(sheet.current!.workbook.shown, ranges))
          }
          onWorkbookChanged={(changed) => {
            if (editable) {
              saver.change(changed);
              setNames(namesIn(changed));
            }
            // The names of the sheets are not protected.
            else setOpened({ document: protect(document), lost });
          }}
        />
      </div>
    </>
  );
}

const namesIn = ({ sheets }: WorkbookDocument) => sheets.map(({ name }) => name);

/** The sheet refuses changes then, and says why. */
function protect(document: WorkbookDocument): WorkbookDocument {
  const book = Workbook.open(document);
  for (const { name } of book.sheets) book.protect(name);
  return book.toDocument();
}
