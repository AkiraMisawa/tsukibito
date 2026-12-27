import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { Expert } from "../shared/chat.ts";
import type { Note } from "../shared/notes.ts";
import { fetchNote, fetchNotes } from "./api.ts";
import { formatMoment, toMinute } from "./dates.ts";
import type { Column } from "./Grid.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { NoteText } from "./NoteText.tsx";
import { expertLink } from "./place.ts";

const Grid = lazy(async () => ({ default: (await import("./Grid.tsx")).Grid<Note> }));

type Props = {
  expert: Expert;
  /** The open note */
  file?: string;
  onError: (error: unknown) => void;
};

/** What an expert has written down, to read. The files are changed by hand or by the expert. */
export function KnowledgePage({ expert: { id }, file, onError }: Props) {
  const texts = useTexts().knowledge;
  const language = useLanguage();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [text, setText] = useState<string | null>(null);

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
    return [
      {
        name: "title",
        header: headers.title,
        value: ({ title }) => title,
        link: ({ file }) => expertLink(id, "knowledge", file),
        least: 180,
        share: 1.2,
      },
      { name: "kind", header: headers.kind, value: ({ kind }) => kinds[kind], least: 108, from: 480 },
      { name: "file", header: headers.file, value: ({ file }) => file, least: 160, share: 1, from: 640 },
      {
        name: "updatedAt",
        header: headers.updatedAt,
        value: ({ updatedAt }) => toMinute(updatedAt),
        format: (value) => formatMoment(String(value), language),
        least: 124,
      },
    ];
  }, [texts, language, id]);

  return (
    <div className="with-panel">
      <main className="sheet">
        <p className="dim small">{notes?.length === 0 ? texts.none : texts.intro}</p>
        {notes && notes.length > 0 && (
          <Suspense>
            <Grid label={texts.label} rows={notes} columns={columns} />
          </Suspense>
        )}
      </main>
      {file && (
        <aside className="panel" aria-label={file}>
          <header>
            <p className="path">{file}</p>
            <a className="round" href={expertLink(id, "knowledge")} aria-label={texts.close}>
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d="M3 3l10 10M13 3L3 13" />
              </svg>
            </a>
          </header>
          <div className="scroll assistant">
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
