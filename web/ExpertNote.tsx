import { useEffect, useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import type { NoteRef } from "../shared/notes.ts";
import { fetchNote } from "./api.ts";
import { Face } from "./Face.tsx";
import { useTexts } from "./language.ts";
import { NoteText } from "./NoteText.tsx";
import { usePeople } from "./people.ts";
import { chatLink, expertLink } from "./place.ts";

type Props = {
  note: Omit<NoteRef, "title">;
  chats: ChatSummary[];
  /** Where the page shows another file of the same expert */
  linkTo: (file: string) => string;
  onError: (error: unknown) => void;
};

/** One thing that an expert knows, beside a conversation that it was used in */
export function ExpertNote({ note: { expert, file }, chats, linkTo, onError }: Props) {
  const texts = useTexts().knowledge;
  const { name, shape } = usePeople()(expert);
  const [text, setText] = useState<string | null>(null);
  const isIt = (note: NoteRef) => note.expert === expert && note.file === file;
  const source = chats
    .filter(({ notes = [] }) => notes.some(({ learnt, undone }) => !undone && learnt.some(isIt)))
    .toSorted((a, b) => a.updatedAt.localeCompare(b.updatedAt))
    .at(-1);

  useEffect(() => {
    let current = true;
    fetchNote(expert, file).then((text) => current && setText(text), onError);
    return () => {
      current = false;
    };
  }, [expert, file]);

  return (
    <>
      <p className="owner small">
        <a href={expertLink(expert, "knowledge", file)}>
          <Face shape={shape} />
          {texts.of(name)}
        </a>
        {source && (
          <span className="dim">
            {texts.from} <a href={chatLink(source.id)}>{source.title}</a>
          </span>
        )}
      </p>
      {text !== null && (
        <div className="assistant">
          <NoteText text={text} file={file} linkTo={linkTo} />
        </div>
      )}
    </>
  );
}
