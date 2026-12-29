import type { NoteRef, ReplyNotes } from "../shared/notes.ts";
import { Face } from "./Face.tsx";
import { useTexts } from "./language.ts";
import { usePeople } from "./people.ts";

type Props = {
  notes: ReplyNotes;
  linkTo: (note: NoteRef) => string;
  /** Takes back what was written down */
  onForget: () => void;
};

/** Which knowledge a reply has read, and what an expert has learnt with it */
export function NotesLine({ notes: { used, learnt, undone }, linkTo, onForget }: Props) {
  const texts = useTexts().knowledge;
  const people = usePeople();
  return (
    <div className="known">
      {used.length > 0 && (
        <p>
          <span className="dim">{texts.used}</span>
          {used.map((note) => (
            <NoteChip key={`${note.expert}/${note.file}`} note={note} link={linkTo(note)} />
          ))}
        </p>
      )}
      {learnt.length > 0 && (
        <p className="learnt">
          <span className="dim">{texts.learnt(people(learnt[0]!.expert).name)}</span>
          {learnt.map((note) => (
            <NoteChip key={note.file} note={note} link={undone ? undefined : linkTo(note)} />
          ))}
          {undone ? (
            <span className="dim">{texts.forgotten}</span>
          ) : (
            <button type="button" className="plain" onClick={onForget}>
              {texts.forget}
            </button>
          )}
        </p>
      )}
    </div>
  );
}

type ChipProps = {
  note: NoteRef;
  /** Not set if it isn't there any more */
  link?: string;
};

/** Something that an expert knows, with the expert's face */
function NoteChip({ note: { expert, title }, link }: ChipProps) {
  const { name, shape } = usePeople()(expert);
  const content = (
    <>
      <Face shape={shape} />
      <span>{title}</span>
    </>
  );
  return link ? (
    <a href={link} title={name}>
      {content}
    </a>
  ) : (
    <s>{content}</s>
  );
}
