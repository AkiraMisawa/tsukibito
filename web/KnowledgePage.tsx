import type { ExGridApi } from "@ex-grid/react";
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Expert } from "../shared/chat.ts";
import type { Note } from "../shared/notes.ts";
import { fetchNote, fetchNotes } from "./api.ts";
import { useGo } from "./beside.ts";
import { formatMoment, toMinute } from "./dates.ts";
import { Edge } from "./Edge.tsx";
import type { Column } from "./Grid.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { NoteText } from "./NoteText.tsx";
import { PageMain } from "./PageMain.tsx";
import { expertLink } from "./place.ts";
import { useEscapeFrom } from "./useEscape.ts";

const Grid = lazy(async () => ({ default: (await import("./Grid.tsx")).Grid<Note> }));

type Props = {
  expert: Expert;
  /** The open note */
  file?: string;
  /** Whether the pane with the note is open */
  paneOpen: boolean;
  onError: (error: unknown) => void;
};

/** What an expert has written down, to read. The files are changed by hand or by the expert. */
export function KnowledgePage({ expert: { id }, file, paneOpen, onError }: Props) {
  const texts = useTexts().knowledge;
  const language = useLanguage();
  const go = useGo();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [text, setText] = useState<string | null>(null);
  const isOpen = file !== undefined && paneOpen;
  const pane = useRef<HTMLElement>(null);
  const reader = useRef<HTMLDivElement>(null);
  const grid = useRef<ExGridApi<Note>>(null);
  const listLink = expertLink(id, "knowledge");
  useEscapeFrom(pane, isOpen ? () => go(listLink) : null);

  // The list would keep Escape and the arrow keys for itself. It gets the keyboard back when the pane closes.
  useLayoutEffect(() => {
    if (isOpen) reader.current!.focus();
    else grid.current?.returnKeyboard();
  }, [isOpen, file]);

  useEffect(() => void fetchNotes(id).then(setNotes, onError), [id]);

  useEffect(() => {
    setText(null);
    if (!file) return;
    let current = true;
    fetchNote(id, file).then((text) => current && setText(text), onError);
    return () => {
      current = false;
    };
  }, [id, file]);

  const columns = useMemo<Column<Note>[]>(() => {
    const { columns: headers, kinds } = texts;
    const linkTo = ({ file }: Note) => expertLink(id, "knowledge", file);
    return [
      {
        name: "title",
        header: headers.title,
        value: ({ title }) => title,
        link: linkTo,
        least: 13,
        share: 1.2,
      },
      { name: "kind", header: headers.kind, value: ({ kind }) => kinds[kind], least: 7.5, from: 34 },
      {
        name: "file",
        header: headers.file,
        value: ({ file }) => file,
        link: linkTo,
        isPlain: true,
        least: 11.5,
        share: 1,
        from: 45,
      },
      {
        name: "updatedAt",
        header: headers.updatedAt,
        value: ({ updatedAt }) => toMinute(updatedAt),
        format: (value) => formatMoment(String(value), language),
        least: 9,
      },
    ];
  }, [texts, language, id]);

  return (
    <div className="with-panel">
      <PageMain className="sheet">
        <p className="dim small">{notes?.length === 0 ? texts.none : texts.intro}</p>
        {notes && notes.length > 0 && (
          <Suspense>
            <Grid ref={grid} label={texts.label} rows={notes} columns={columns} />
          </Suspense>
        )}
      </PageMain>
      {isOpen && (
        <aside className="panel" aria-label={file} ref={pane}>
          <Edge of="file" />
          <header>
            <p className="path">{file}</p>
            <a className="icon" href={listLink} aria-label={texts.close} title={`${texts.close} (Esc)`}>
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d="M3 3l10 10M13 3L3 13" />
              </svg>
            </a>
          </header>
          <div className="scroll assistant" ref={reader} tabIndex={-1}>
            {text !== null && (
              <NoteText
                text={text}
                file={file}
                linkTo={(other) => expertLink(id, "knowledge", other)}
              />
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
