import "@ex-grid/core/styles.css";
import {
  japaneseGridWords,
  type GridColumn,
  type GridColumnMenuSlotContext,
  type GridTemplateCell,
} from "@ex-grid/core";
import { ExGrid, templateColumn, useMenuItems } from "@ex-grid/react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { Language } from "../shared/locales/index.ts";
import { useAppearance } from "./appearance.ts";
import { useLanguage } from "./language.ts";

/** Of the header too, in relation to the text */
const ROW_HEIGHT = 2;
const SCROLLBAR_PX = 12;
const BORDERS_PX = 2;
/** ex-grid brings its own translations. Languages without one get English */
const WORDS: Partial<Record<Language, (id: string) => string | undefined>> = {
  ja: japaneseGridWords,
};

export type Column<Row> = {
  name: string;
  header: string;
  type?: "text" | "number";
  /** What to sort, filter and copy */
  value: (row: Row) => string | number | null | undefined;
  format?: (value: string | number) => string;
  /** What to show instead of the value */
  render?: (row: Row) => ReactNode;
  /** Where the value leads to */
  link?: (row: Row) => string;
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
};

/** An ex-grid that is as wide as its parent */
export function Grid<Row>({ label, rows, columns, maxRows }: Props<Row>) {
  const language = useLanguage();
  const { fontSize, font } = useAppearance();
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
  const gridFont = useMemo(() => ({ family: font, sizePx: fontSize }), [font, fontSize]);

  return (
    <div
      className="grid"
      ref={frame}
      style={
        maxRows
          ? ({ "--grid-height": `${contentHeight + BORDERS_PX}px` } as CSSProperties)
          : { flex: 1 }
      }
    >
      {size.width > 0 && (
        <ExGrid
          rows={rows}
          columns={gridColumns}
          rowHeight={rowHeight}
          headerHeight={rowHeight}
          headerDisplay="compact"
          viewportWidth="stretch"
          viewportHeight="stretch"
          highlightHoverRow
          font={gridFont}
          ariaLabel={label}
          commandLabel={WORDS[language]}
          locale={language}
          chrome={CHROME}
        />
      )}
    </div>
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

function toGridColumn<Row>(
  { name, header, type = "text", value, format, render, link }: Column<Row>,
  px: number,
): GridColumn<Row> {
  const column: GridColumn<Row> = {
    name,
    header,
    type,
    width: { px },
    filterUi: type === "number" ? "condition" : "valueList",
    value: (row) => value(row) ?? null,
    ...(format && { format: (value) => format(value as string | number) }),
  };
  if (link) {
    return templateColumn(column, (cell) => (
      <CellLink {...cell} href={link(cell.row)}>
        {value(cell.row)}
      </CellLink>
    ));
  }
  return render ? templateColumn(column, ({ row }) => render(row)) : column;
}

type CellLinkProps = Pick<GridTemplateCell<unknown>, "focusRequest" | "takeKeyboard"> & {
  href: string;
  children: ReactNode;
};

/** The arrow keys move between the cells. Space goes into this one, and Enter then follows the link. */
function CellLink({ focusRequest, takeKeyboard, href, children }: CellLinkProps) {
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (focusRequest) takeKeyboard(link.current!);
  }, [focusRequest]);
  // The grid leaves clicks and keys on elements of this class alone.
  return (
    <a ref={link} className="title-link ex-interactive" tabIndex={-1} href={href}>
      {children}
    </a>
  );
}
