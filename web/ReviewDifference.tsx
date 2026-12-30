import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { FileChange } from "../shared/chat.ts";
import { readPatch, type PatchLine } from "../shared/patch.ts";
import type { Remark, ReviewComment } from "../shared/reviews.ts";
import { showUnseen } from "../shared/unseen.ts";
import { useTexts } from "./language.ts";
import { ReplyText } from "./ReplyText.tsx";
import { UnseenInPatch } from "./Unseen.tsx";
import { useUnfinished } from "./unfinished.ts";

/** What the user can do with comments. All of it resolves once the page shows the outcome. */
export type CommentActions = {
  add: (remark: Omit<Remark, "start">) => Promise<void>;
  change: (id: string, text: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
};

type FileProps = {
  /** The id of the review */
  review: string;
  file: FileChange;
  /** Those on this file */
  comments: ReviewComment[];
  open: boolean;
  actions: CommentActions;
};

const LOOKS: Record<PatchLine["mark"], string> = {
  "+": "plus",
  "-": "minus",
  "@": "place",
  ...{ " ": "", "": "place" },
};

/** What changes in a file, with the comments below their lines */
export function ReviewFile({ review, file, comments, open: opensAtOnce, actions }: FileProps) {
  const allTexts = useTexts();
  const texts = allTexts.review;
  const { path, from, added, removed, content } = file;
  const place = `${review} comment ${path}`;
  /** The lines that get a new comment, each by its side and its number */
  const { value: writing, set: setWriting } = useUnfinished<string[]>(place, []);
  const [open, setOpen] = useState(opensAtOnce || writing.length > 0);
  const lines = useMemo(() => readPatch(content ?? ""), [content]);

  /** A removed line has only its old number. */
  const placeOf = (line: PatchLine) => {
    const side = line.new === null ? ("old" as const) : ("new" as const);
    return { side, line: line[side] };
  };

  return (
    <details open={open} onToggle={({ currentTarget }) => setOpen(currentTarget.open)}>
      <summary>
        <span className="path">
          {path}
          {from && <small> ← {from}</small>}
        </span>
        <span className="count plus">+{added}</span>
        <span className="count minus">-{removed}</span>
        {comments.length > 0 && <span className="count">{texts.comments(comments.length)}</span>}
      </summary>
      {content === null && (
        <>
          <p className="dim">{allTexts.change.tooLong}</p>
          {comments.map((comment) => (
            <CommentCard key={comment.id} review={review} comment={comment} actions={actions} />
          ))}
        </>
      )}
      {/* A closed file costs nothing. */}
      {open && content === "" && <p className="dim">{allTexts.changes.sameText}</p>}
      {open && content && <UnseenInPatch patch={content} />}
      {open && content && (
        <div className="patch">
          {lines.map((line, index) => {
            const { side, line: number } = placeOf(line);
            const name = `${side} ${number}`;
            const stopWriting = () => setWriting((names) => names.filter((other) => other !== name));
            const here = comments.filter((comment) => line[comment.side] === comment.line);
            return (
              <Fragment key={index}>
                <div className={`patch-line ${LOOKS[line.mark]}`}>
                  <span className="number">{line.old}</span>
                  <span className="number">{line.new}</span>
                  {number !== null && (
                    <button
                      type="button"
                      className="add-comment"
                      aria-label={texts.commentOn(number)}
                      title={texts.commentOn(number)}
                      onClick={() => setWriting((names) => [...new Set([...names, name])])}
                    >
                      +
                    </button>
                  )}
                  <code>{number === null ? line.text : `${line.mark}${showUnseen(line.text)}`}</code>
                </div>
                {here.map((comment) => (
                  <CommentCard key={comment.id} review={review} comment={comment} actions={actions} />
                ))}
                {number !== null && writing.includes(name) && (
                  <div className="remark">
                    <Editor
                      place={`${place} ${name}`}
                      label={texts.commentOn(number)}
                      onSave={(text) => actions.add({ path, side, line: number, text })}
                      onClose={stopWriting}
                    />
                  </div>
                )}
              </Fragment>
            );
          })}
        </div>
      )}
    </details>
  );
}

type CardProps = {
  /** The id of the review */
  review: string;
  comment: ReviewComment;
  actions: CommentActions;
  /** Says where it belongs, if that isn't clear already */
  at?: string;
};

/** A comment, which the user can change as long as it isn't on GitHub */
export function CommentCard({ review, comment, actions, at }: CardProps) {
  const texts = useTexts().review;
  const { id, start, line, text, sent } = comment;
  const place = `${review} changed ${id}`;
  const { value: editing, set: setEditing } = useUnfinished(place, false);
  const lines = start !== null && start < line ? texts.lines(start, line) : null;

  if (editing) {
    return (
      <div className="remark">
        <Editor
          place={`${place} text`}
          label={texts.commentOn(line)}
          initialText={text}
          onSave={(text) => actions.change(id, text)}
          onClose={() => setEditing(false)}
        />
      </div>
    );
  }
  return (
    <div className={sent ? "remark sent" : "remark"} role="group" aria-label={texts.commentOn(line)}>
      <div className="remark-head">
        <small>{[sent ? texts.onGitHub : texts.draft, at, lines].filter(Boolean).join(" · ")}</small>
        {!sent && (
          <>
            <button type="button" className="plain" onClick={() => setEditing(true)}>
              {texts.edit}
            </button>
            <button type="button" className="plain" onClick={() => void actions.remove(id)}>
              {texts.remove}
            </button>
          </>
        )}
      </div>
      <ReplyText text={text} writing={false} />
    </div>
  );
}

type EditorProps = {
  /** Where the text stays until it is saved or given up */
  place: string;
  label: string;
  initialText?: string;
  /** Whether nothing at all can be saved, too */
  allowsNone?: boolean;
  onSave: (text: string) => Promise<void>;
  /** The text is saved or given up. */
  onClose: () => void;
};

export function Editor({ place, label, initialText = "", allowsNone = false, onSave, onClose }: EditorProps) {
  const { review: texts, outdated } = useTexts();
  const options = { original: initialText };
  const { value: text, set: setText, isOutdated, finish } = useUnfinished(place, initialText, options);
  const [saving, setSaving] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  // The buttons are to be seen, too. In new browsers this returns a promise, which React must not get.
  useEffect(() => void form.current!.scrollIntoView({ block: "nearest" }), []);

  function close() {
    finish();
    onClose();
  }

  async function save() {
    setSaving(true);
    // The page says what went wrong, and the text stays.
    await onSave(text.trim()).then(close, () => setSaving(false));
  }

  return (
    <form
      ref={form}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <textarea autoFocus rows={3} aria-label={label} value={text} onChange={({ target }) => setText(target.value)} />
      {isOutdated && !saving && <p className="notice">{outdated.replaced}</p>}
      <div className="choices">
        <button type="submit" className="main" disabled={saving || !(allowsNone || text.trim())}>
          {texts.save}
        </button>
        <button type="button" onClick={close}>
          {texts.cancel}
        </button>
      </div>
    </form>
  );
}
