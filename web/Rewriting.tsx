import { useState, type SubmitEvent } from "react";
import { useTexts } from "./language.ts";
import { useUnfinished } from "./unfinished.ts";

type Props = {
  /** Where what the user has written stays until it is saved or given up */
  place: string;
  /** What it is, for the field */
  label: string;
  text: string;
  /** Whether nothing may be left of it */
  required?: boolean;
  /** Whether somebody has changed it since, so that it can't be saved any more */
  isOutdated?: boolean;
  /** Says itself what goes wrong, and returns whether it worked. */
  onSave: (text: string) => Promise<boolean>;
  onCancel: () => void;
};

/** A text in the hands of the user */
export function Rewriting({ place, label, text, required = false, isOutdated, onSave, onCancel }: Props) {
  const { memoryPart: texts, chats, outdated } = useTexts();
  const { value: draft, set: setDraft, finish } = useUnfinished(place, text);
  const [saving, setSaving] = useState(false);

  async function save(event: SubmitEvent) {
    event.preventDefault();
    setSaving(true);
    if (await onSave(draft)) finish();
    setSaving(false);
  }

  return (
    <form className="rewriting" onSubmit={(event) => void save(event)}>
      <textarea autoFocus aria-label={label} value={draft} onChange={({ target }) => setDraft(target.value)} />
      {isOutdated && !saving && <p className="notice">{outdated.refused}</p>}
      <div className="choices">
        <button type="submit" className="main" disabled={saving || (required && !draft.trim())}>
          {texts.save}
        </button>
        <button
          type="button"
          onClick={() => {
            finish();
            onCancel();
          }}
        >
          {chats.cancel}
        </button>
      </div>
    </form>
  );
}
