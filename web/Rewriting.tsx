import { useState, type SubmitEvent } from "react";
import { useTexts } from "./language.ts";

type Props = {
  /** What it is, for the field */
  label: string;
  text: string;
  /** Whether nothing may be left of it */
  required?: boolean;
  /** Has said itself what went wrong if it returns without having closed this. */
  onSave: (text: string) => Promise<void>;
  onCancel: () => void;
};

/** A text in the hands of the user. What they have written stays there until it is saved. */
export function Rewriting({ label, text, required = false, onSave, onCancel }: Props) {
  const { memoryPart: texts, chats } = useTexts();
  const [draft, setDraft] = useState(text);
  const [saving, setSaving] = useState(false);

  async function save(event: SubmitEvent) {
    event.preventDefault();
    setSaving(true);
    await onSave(draft);
    setSaving(false);
  }

  return (
    <form className="rewriting" onSubmit={(event) => void save(event)}>
      <textarea autoFocus aria-label={label} value={draft} onChange={({ target }) => setDraft(target.value)} />
      <div className="choices">
        <button type="submit" className="main" disabled={saving || (required && !draft.trim())}>
          {texts.save}
        </button>
        <button type="button" onClick={onCancel}>
          {chats.cancel}
        </button>
      </div>
    </form>
  );
}
