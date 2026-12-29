import { useEffect, useRef, useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import { renameRequest, suggestTitle } from "./api.ts";
import { useTexts } from "./language.ts";
import { useSaveOnLeave } from "./useSaveOnLeave.ts";

type Props = {
  chat: Pick<ChatSummary, "id" | "title">;
  /** Called when the title has changed. The field stays until the new one is there. */
  onChange: () => Promise<void>;
  onClose: () => void;
  onError: (error: unknown) => void;
};

/** Changes the title of a thread. It is saved with Enter or when the user leaves the field, and Escape takes it back. */
export function TitleField({ chat: { id, title }, onChange, onClose, onError }: Props) {
  const texts = useTexts().project.naming;
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(title);
  /** Set while a model looks for a title */
  const [search, setSearch] = useState<AbortController | null>(null);
  /** Whether it is saved or taken back */
  const over = useRef(false);

  function save() {
    const next = text.trim();
    if (over.current || !next || next === title) return;
    over.current = true;
    renameRequest(id, next)
      .then(onChange)
      .then(onClose, (error: unknown) => {
        over.current = false;
        onError(error);
      });
  }

  /** Closes the field, at once if there is nothing to save. */
  function leave() {
    save();
    if (!over.current) onClose();
  }

  const leaving = useSaveOnLeave(save);
  useEffect(() => () => search?.abort(), [search]);

  async function suggest() {
    const search = new AbortController();
    setSearch(search);
    try {
      const found = await suggestTitle(id, search.signal);
      // What they have typed since then is what they want.
      setText((now) => (now === text ? found : now));
      field.current?.focus();
    } catch (error) {
      if (!search.signal.aborted) onError(error);
    } finally {
      setSearch(null);
    }
  }

  return (
    <span
      className="title-field"
      onFocus={leaving.onFocus}
      onBlur={({ currentTarget, relatedTarget }) => {
        if (currentTarget.contains(relatedTarget)) return;
        leaving.onBlur();
        leave();
      }}
    >
      <input
        ref={field}
        autoFocus
        value={text}
        aria-label={texts.field}
        maxLength={200}
        onFocus={({ target }) => target.select()}
        onChange={({ target }) => setText(target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") leave();
          if (event.key !== "Escape") return;
          // It goes back to nothing else at the same time.
          event.preventDefault();
          over.current = true;
          onClose();
        }}
      />
      <button
        type="button"
        className="icon"
        aria-label={search ? texts.suggesting : texts.suggest}
        title={search ? texts.suggesting : texts.suggest}
        aria-busy={search !== null}
        // The field keeps the focus, also in browsers that don't give it to buttons.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => !search && void suggest()}
      >
        <svg viewBox="0 0 18 18" width="16" height="16" fill="none" aria-hidden="true">
          <path d="M6.5 12.5c0-1.6-2-2.6-2-5.2a4.5 4.5 0 0 1 9 0c0 2.6-2 3.6-2 5.2zM7 15.5h4" />
        </svg>
      </button>
    </span>
  );
}
