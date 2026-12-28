import { createContext, useContext, useEffect, useMemo, useRef } from "react";
import type { InquiryQuestion } from "../shared/inquiries.ts";
import { Grid, type CellKeyboard, type Column } from "./Grid.tsx";
import { useGridFont } from "./gridFont.ts";
import { useTexts } from "./language.ts";
import { toTable, type TableRow } from "./table.ts";
import { MAX_VISIBLE_ROWS, toColumn } from "./TableGrid.tsx";

/** What the checkbox and the word for a recommendation take, in relation to the size of the text */
const CHECKBOX = 2;
const RECOMMENDED = 7;

type Picks = { picked: string[]; onToggle: (label: string) => void };

/** Reaches the cells without a new set of columns, for which the grid would paint everything again */
const PicksContext = createContext<Picks>({ picked: [], onToggle: () => {} });

type Props = { question: InquiryQuestion } & Picks;

/** Rows to pick from. The first column names them */
export default function PickGrid({ question, picked, onToggle }: Props) {
  const font = useGridFont();
  const { rows, columns } = useMemo(() => {
    const { columns = [], options } = question;
    const table = toTable(columns, options.map(({ label, values = [] }) => [label, ...values]));
    const best = new Set(options.flatMap(({ label, recommended }) => (recommended ? label : [])));
    const [first, ...others] = table.columns.map((_, index) => toColumn(table, index, font)) as [Column<TableRow>];
    const names: Column<TableRow> = {
      ...first,
      type: "text",
      least: first.least + CHECKBOX + RECOMMENDED,
      value: ({ texts }) => texts[0],
      format: undefined,
      render: ({ texts }, keyboard) => <Pick label={texts[0]!} best={best.has(texts[0]!)} {...keyboard} />,
    };
    return { rows: table.rows, columns: [names, ...others] };
  }, [question, font]);
  return (
    <PicksContext value={{ picked, onToggle }}>
      <Grid label={question.question} rows={rows} columns={columns} maxRows={MAX_VISIBLE_ROWS} />
    </PicksContext>
  );
}

type PickProps = { label: string; best: boolean } & CellKeyboard;

function Pick({ label, best, focusRequest, takeKeyboard }: PickProps) {
  const { picked, onToggle } = useContext(PicksContext);
  const { recommended } = useTexts().inquiry;
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusRequest) takeKeyboard(box.current!);
  }, [focusRequest]);
  // The grid leaves clicks and keys on elements of this class alone.
  return (
    <label className="pick-one ex-interactive">
      <input
        ref={box}
        type="checkbox"
        className="ex-interactive"
        tabIndex={-1}
        checked={picked.includes(label)}
        onChange={() => onToggle(label)}
      />
      {label}
      {best && <span className="best">{recommended}</span>}
    </label>
  );
}
