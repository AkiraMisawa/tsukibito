import { useEffect, useMemo, useRef } from "react";
import type { Term } from "../shared/glossary.ts";
import { Grid, type CellKeyboard, type Column } from "./Grid.tsx";
import { useTexts } from "./language.ts";

const MAX_ROWS = 12;

type Props = {
  terms: Term[];
  /** Keep the same function between renders. */
  onRemove: (term: Term) => void;
};

/** The glossary as a table, in the order in which the terms go along with a recording */
export default function GlossaryGrid({ terms, onRemove }: Props) {
  const texts = useTexts().voice;
  const columns = useMemo((): Column<Term>[] => {
    const originOf = ({ origin, sources }: Term) =>
      origin === "found" ? texts.foundIn(sources.map(({ name }) => name)) : texts.origins[origin];
    return [
      { name: "write", header: texts.columns.write, value: ({ write }) => write, least: 9, share: 1 },
      { name: "heard", header: texts.columns.heard, value: ({ heard }) => heard.join(", "), least: 9, share: 1 },
      { name: "origin", header: texts.columns.origin, value: originOf, least: 10, share: 1, from: 34 },
      {
        name: "remove",
        header: texts.columns.remove,
        value: () => null,
        render: (term, keyboard) => <Remove term={term} onRemove={onRemove} {...keyboard} />,
        least: 7,
      },
    ];
  }, [texts, onRemove]);
  return <Grid label={texts.glossary} rows={terms} columns={columns} maxRows={MAX_ROWS} />;
}

type RemoveProps = { term: Term; onRemove: (term: Term) => void } & CellKeyboard;

function Remove({ term, onRemove, focusRequest, takeKeyboard }: RemoveProps) {
  const texts = useTexts().voice;
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focusRequest) takeKeyboard(button.current!);
  }, [focusRequest]);
  // The grid leaves clicks and keys on elements of this class alone.
  return (
    <button
      ref={button}
      type="button"
      className="link ex-interactive"
      tabIndex={-1}
      aria-label={texts.removeOf(term.write)}
      onClick={() => onRemove(term)}
    >
      {texts.remove}
    </button>
  );
}
