import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { isComposing, isEnter } from "./enter.ts";
import { nameOfKeys } from "./keys.ts";
import { useTexts } from "./language.ts";
import { nameLines } from "./parts.ts";
import { ReplyText } from "./ReplyText.tsx";
import { StateMark } from "./State.tsx";
import type { ShownNote } from "./useNotes.ts";

type FieldProps = {
  onChange: (text: string) => void;
  /** Keeps it for later. */
  onKeep: () => void;
  /** Sends it at once, with everything else that the user has written. */
  onSend: () => void;
  onCancel: () => void;
};

type Props = FieldProps & {
  note: ShownNote;
  isWriting: boolean;
  /** Whether somebody works on it, or will */
  running: boolean;
  /** Whether nobody sees its lines any more, so that it has to show them itself */
  isLost: boolean;
  /** Whether it stands outside of its file */
  isApart?: boolean;
  onEdit: () => void;
  onDelete: () => void;
  /** Writes another one about the same lines. */
  onReply: () => void;
  onPutAway: () => void;
};

/** What the user says about lines of a change, below them, and what came of it */
export function NoteBox({ note, isWriting, running, isLost, isApart = false, onEdit, onDelete, onReply, onPutAway, ...field }: Props) {
  const texts = useTexts().notes;
  const { id, key, lines, text, sent } = note;
  const name = nameLines(key, lines.lines);
  const answer = sent?.answer;
  const former = isLost && (
    <>
      <p className="small dim">{texts.lost}</p>
      <pre className="dim">{lines.text}</pre>
    </>
  );
  return (
    <section className="line-note" data-note={id} aria-label={texts.on(name)}>
      {isApart && <b className="small">{name}</b>}
      {isWriting ? (
        <>
          {former}
          <NoteField name={name} text={text} {...field} />
        </>
      ) : (
        <>
          <header>
            {!sent ? texts.unsent : answer ? texts.yours : running ? <Working>{texts.working}</Working> : texts.open}
            <span>
              {sent ? (
                <button type="button" className="plain" onClick={onReply}>
                  {texts.reply}
                </button>
              ) : (
                <button type="button" className="plain" onClick={onEdit}>
                  {texts.edit}
                </button>
              )}
              <button type="button" className="plain" onClick={sent ? onPutAway : onDelete}>
                {sent ? texts.putAway : texts.delete}
              </button>
            </span>
          </header>
          {former}
          <p>{text}</p>
        </>
      )}
      {answer && (
        <div className="answer">
          <b className={answer.changed ? "changed" : "unchanged"}>{answer.changed ? texts.changed : texts.unchanged}</b>{" "}
          <ReplyText text={answer.said} writing={false} />
        </div>
      )}
    </section>
  );
}

const Working = ({ children }: { children: string }): ReactNode => (
  <span>
    <StateMark state="working" /> {children}
  </span>
);

function NoteField({ name, text, onChange, onKeep, onSend, onCancel }: FieldProps & { name: string; text: string }) {
  const texts = useTexts().notes;
  const field = useRef<HTMLTextAreaElement>(null);

  // The library has made room for it by then.
  useEffect(() => {
    const { length } = field.current!.value;
    field.current!.focus();
    field.current!.setSelectionRange(length, length);
  }, []);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && !isComposing(event)) onCancel();
    else if (isEnter(event)) (event.metaKey || event.ctrlKey ? onSend : onKeep)();
    else return;
    event.preventDefault();
  }

  return (
    <>
      <textarea
        ref={field}
        rows={2}
        value={text}
        placeholder={texts.placeholder}
        aria-label={texts.on(name)}
        onChange={({ target }) => onChange(target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="actions">
        <button type="button" className="main" onClick={onKeep}>
          {texts.keep}
        </button>
        <button type="button" onClick={onCancel}>
          {texts.cancel}
        </button>
        <small className="dim">{texts.hint(nameOfKeys("Mod+Enter"))}</small>
      </div>
    </>
  );
}
