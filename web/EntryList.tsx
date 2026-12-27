import { useState, type SubmitEvent } from "react";
import { useTexts } from "./language.ts";

type Props = {
  entries: string[];
  /** What to write into the field */
  label: string;
  /** An example of it */
  placeholder?: string;
  removeLabel: (entry: string) => string;
  /** Returns whether it worked. If not, what the user has typed comes back. */
  onChange: (entries: string[]) => Promise<boolean>;
};

/** Paths or addresses, each with a button that takes it out, and a field for another one */
export function EntryList({ entries, label, placeholder = label, removeLabel, onChange }: Props) {
  const texts = useTexts().project;
  const [added, setAdded] = useState("");

  async function add(event: SubmitEvent) {
    event.preventDefault();
    const entry = added.trim();
    if (!entry) return;
    // The user can go on with the next one meanwhile.
    setAdded("");
    if (!(await onChange([...new Set([...entries, entry])]))) setAdded((now) => now || added);
  }

  return (
    <>
      {entries.length > 0 && (
        <ul>
          {entries.map((entry) => (
            <li key={entry} className="given">
              <span className="path">{entry}</span>
              <button
                type="button"
                className="round"
                aria-label={removeLabel(entry)}
                title={removeLabel(entry)}
                onClick={() => void onChange(entries.filter((each) => each !== entry))}
              >
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <path d="M3 3l10 10M13 3L3 13" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="add-given" onSubmit={(event) => void add(event)}>
        <input
          value={added}
          placeholder={placeholder}
          aria-label={label}
          onChange={(event) => setAdded(event.target.value)}
        />
        <button type="submit">{texts.addGiven}</button>
      </form>
    </>
  );
}
