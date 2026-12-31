import "@ex-grid/core/styles.css";
import {
  InMemoryGridSource,
  japaneseGridWords,
  type CopyPlan,
  type GridColumn,
  type GridColumnMenuSlotContext,
  type GridCopyRequest,
  type GridSelection,
  type GridTemplateCell,
  type SelectionRange,
} from "@ex-grid/core";
import { ExGrid, templateColumn, useMenuItems, type ExGridApi } from "@ex-grid/react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import type { Language } from "../shared/locales/index.ts";
import { copyCells, MOST_SELECTED, ownCopies, type CopiedColumn, type ReadCells } from "./copying.ts";
import { useGridFont } from "./gridFont.ts";
import { useLanguage } from "./language.ts";
import { formatNumber, type NumberStyle } from "./table.ts";
import { useSelect } from "./pointing.ts";
import { pressEscape } from "./useEscape.ts";

/** Of the header too, in relation to the text */
const ROW_HEIGHT = 2;
const SCROLLBAR_PX = 12;
/** ex-grid brings its own translations. Languages without one get English */
const WORDS: Partial<Record<Language, (id: string) => string | undefined>> = {
  ja: japaneseGridWords,
};

/** Lets something in a cell take the keyboard when the user goes into the cell */
export type CellKeyboard = Pick<GridTemplateCell<unknown>, "focusRequest" | "takeKeyboard">;

export type Column<Row> = {
  name: string;
  header: string;
  type?: "text" | "number";
  /** What to sort, filter and copy */
  value: (row: Row) => string | number | null | undefined;
  format?: (value: string | number) => string;
  /** How to show numbers, instead of `format`. A copy keeps this too */
  number?: NumberStyle;
  /** What to show instead of the value */
  render?: (row: Row, keyboard: CellKeyboard) => ReactNode;
  /** Has only a small sign in its cells, which nobody sorts or filters by */
  sign?: true;
  /** Where the value leads to */
  link?: (row: Row) => string;
  /** Whether the link looks like the cells without one, because another column has the title */
  isPlain?: boolean;
  /** The narrowest it gets, in relation to the size of the text like "em" in CSS */
  least: number;
  /** Its part of the width that is left over */
  share?: number;
  /** Left out if the grid is narrower than this, also in relation to the text */
  from?: number;
};

type Props<Row> = {
  label: string;
  rows: Row[];
  /** Keep the same array for as long as nothing in it changes, because the grid paints again for a new one. */
  columns: Column<Row>[];
  /** Shows up to this many rows at once. If not given, the grid is as high as its parent. */
  maxRows?: number;
  /** Gets what reads the selected cells, or null if there are none. */
  onSelect?: (read: ReadCells) => void;
  ref?: Ref<ExGridApi<Row>>;
};

/** An ex-grid that is as wide as its parent */
export function Grid<Row>({ label, rows, columns, maxRows, onSelect: own, ref }: Props<Row>) {
  const onSelect = useSelect(own);
  const language = useLanguage();
  const font = useGridFont();
  const fontSize = font.sizePx;
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = frame.current!;
      setSize((size) => (size.width === width && size.height === height ? size : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);

  const shown = columns.filter(({ from = 0 }) => size.width >= from * fontSize);
  const least = shown.reduce((sum, column) => sum + column.least * fontSize, 0);
  const rowHeight = Math.round(ROW_HEIGHT * fontSize);
  // With `viewportHeight="rows"`, a filter would make the grid too low for the menu that clears it.
  const visibleRows = Math.min(rows.length, maxRows ?? rows.length);
  const contentHeight =
    (1 + visibleRows) * rowHeight + (least > size.width ? SCROLLBAR_PX : 0);
  const scrolls = maxRows ? rows.length > maxRows : contentHeight > size.height;
  const rest = Math.max(0, size.width - (scrolls ? SCROLLBAR_PX : 0) - least);

  const gridColumns = useMemo(() => {
    const shares = shown.reduce((sum, { share = 0 }) => sum + share, 0);
    return shown.map((column) => {
      const extra = (rest * (column.share ?? 0)) / (shares || 1);
      return toGridColumn(column, Math.floor(column.least * fontSize + extra));
    });
  }, [columns, shown.length, rest, fontSize]);

  // Sorts and filters the rows. The grid makes one like this if it gets rows, but doesn't hand it out.
  const source = useMemo(() => InMemoryGridSource.from(rows), [rows]);
  const copyAnswer = useMemo(() => {
    return ({ plan, withHeaders }: GridCopyRequest) => {
      const { rows, columns } = inPlan(plan, source.snapshot().window, shown);
      return { kind: "write" as const, ...copyRows(rows, columns, withHeaders) };
    };
  }, [source, columns, shown.length]);

  function select({ ranges, isEmpty }: GridSelection) {
    const read = ({ topRow, rowCount, leftColumn, columnCount }: SelectionRange, withHeader: boolean) => {
      const rows = source.snapshot().window.slice(topRow, topRow + Math.min(rowCount, MOST_SELECTED));
      return copyRows(rows, shown.slice(leftColumn, leftColumn + columnCount), withHeader).text;
    };
    const readAll = (withHeader: boolean) =>
      ranges.map((range) => read(range, withHeader)).join("").replaceAll("\r\n", "\n").trimEnd();
    onSelect!(isEmpty ? null : () => ({ text: readAll(true), name: readAll(false) }));
  }

  // When the grid goes away, so does its selection.
  useEffect(() => () => onSelect?.(null), []);

  useLayoutEffect(() => {
    ownCopies.set(frame.current!, () => copyRows(source.snapshot().window, shown, true));
  });

  return (
    <div className="grid" ref={frame} style={maxRows ? undefined : { flex: 1 }}>
      {size.width > 0 && (
        <ExGrid
          ref={ref}
          source={source}
          copyAnswer={copyAnswer}
          columns={gridColumns}
          rowHeight={rowHeight}
          headerHeight={rowHeight}
          headerDisplay="compact"
          // There is no room for its button beside the name of a small sign.
          hideColumnMenu={columns.some(({ sign }) => sign)}
          viewportWidth="stretch"
          viewportHeight={maxRows ? contentHeight : "stretch"}
          highlightHoverRow
          font={font}
          ariaLabel={label}
          commandLabel={WORDS[language]}
          locale={language}
          chrome={CHROME}
          onSelectionChanged={onSelect && select}
          // The grid keeps the key from the page, also when it has nothing to close itself.
          onLeave={() => pressEscape(frame.current)}
        />
      )}
    </div>
  );
}

/** What the ranges of a selection hold. ex-grid takes only those that are together a rectangle. */
function inPlan<Row>({ segments, orientation }: CopyPlan, rows: readonly Row[], columns: Column<Row>[]) {
  const [first] = segments;
  const down = orientation === "vertical" ? segments : [first!];
  const across = orientation === "vertical" ? [first!] : segments;
  return {
    rows: down.flatMap(({ topRow, rowCount }) => rows.slice(topRow, topRow + rowCount)),
    columns: across.flatMap(({ leftColumn, columnCount }) =>
      columns.slice(leftColumn, leftColumn + columnCount),
    ),
  };
}

function copyRows<Row>(rows: readonly Row[], columns: Column<Row>[], withHeaders: boolean) {
  const shown = columns.map(
    ({ header, type, number = null }): CopiedColumn =>
      type === "number" ? { header, number } : { header },
  );
  const cells = rows.map((row) =>
    columns.map((column) => {
      const value = column.value(row) ?? null;
      const text = value === null ? "" : (formatOf(column)?.(value) ?? String(value));
      return { text, number: typeof value === "number" ? value : null };
    }),
  );
  return copyCells(shown, cells, withHeaders);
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

function formatOf<Row>({ number, format }: Column<Row>): Column<Row>["format"] {
  return number ? (value) => formatNumber(value as number, number) : format;
}

function toGridColumn<Row>(column: Column<Row>, px: number): GridColumn<Row> {
  const { name, header, type = "text", value, render, sign, link, isPlain } = column;
  const format = formatOf(column);
  const shown: GridColumn<Row> = {
    name,
    header,
    type,
    width: { px },
    filterUi: type === "number" ? "condition" : "valueList",
    value: (row) => value(row) ?? null,
    ...(sign && { queryable: false, align: "center" }),
    ...(format && { format: (value) => format(value as string | number) }),
  };
  if (link) {
    return templateColumn(shown, (cell) => (
      <CellLink {...cell} href={link(cell.row)} isPlain={isPlain}>
        {value(cell.row)}
      </CellLink>
    ));
  }
  return render ? templateColumn(shown, ({ row, ...cell }) => render(row, cell)) : shown;
}

type CellLinkProps = CellKeyboard & {
  href: string;
  isPlain?: boolean;
  children: ReactNode;
};

/** The arrow keys move between the cells. Space goes into this one, and Enter then follows the link. */
function CellLink({ focusRequest, takeKeyboard, href, isPlain, children }: CellLinkProps) {
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (focusRequest) takeKeyboard(link.current!);
  }, [focusRequest]);
  // The grid leaves clicks and keys on elements of this class alone.
  return (
    <a ref={link} className={`cell-link ex-interactive${isPlain ? "" : " title-link"}`} tabIndex={-1} href={href}>
      {children}
    </a>
  );
}
