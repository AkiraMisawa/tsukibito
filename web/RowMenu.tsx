import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useTexts } from "./language.ts";

type Item = { text: string; key: string; shown?: string; onPick: () => void };

type Props = {
  label: string;
  items: Item[];
  /** Deletes it. The menu asks first */
  onDelete?: () => void;
};

/** What the user can do with something in a list, also with one key each while it is open */
export function RowMenu({ label, items, onDelete }: Props) {
  const id = useId();
  const { chats: texts } = useTexts();
  const menu = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  const deletion: Item = { text: texts.delete, key: "Backspace", shown: "⌫", onPick: () => setAsking(true) };
  const all = [
    ...items.map((item) => ({ ...item, onPick: pick(item.onPick) })),
    ...(onDelete ? [{ ...deletion, look: "alert" }] : []),
  ];

  function pick(action: () => void) {
    return () => {
      menu.current!.hidePopover();
      action();
    };
  }

  function onKeyDown(event: KeyboardEvent) {
    const { key, ctrlKey, metaKey, altKey } = event;
    if (asking || ctrlKey || metaKey || altKey || !menu.current!.matches(":popover-open")) return;
    const item = all.find((item) => item.key === (key.length === 1 ? key.toLowerCase() : key));
    if (!item) return;
    // Otherwise the field that opens gets the letter.
    event.preventDefault();
    item.onPick();
  }

  const renderItem = ({ text, key, shown = key.toUpperCase(), look, onPick }: Item & { look?: string }) => (
    <button key={key} type="button" className={look} aria-label={text} aria-keyshortcuts={key} onClick={onPick}>
      {text}
      <kbd>{shown}</kbd>
    </button>
  );

  return (
    <span onKeyDown={onKeyDown}>
      <button type="button" className="icon" popoverTarget={id} aria-label={label} title={label}>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3 8h.01M8 8h.01M13 8h.01" />
        </svg>
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="group"
        aria-label={label}
        className="row-menu"
        tabIndex={-1}
        onToggle={({ newState }) => {
          if (newState === "open") menu.current!.focus();
          else setAsking(false);
        }}
      >
        {asking ? (
          <>
            <p className="dim small">{texts.deleteWarning}</p>
            <button type="button" className="alert" onClick={pick(onDelete!)}>
              {texts.confirmDelete}
            </button>
            <button type="button" autoFocus onClick={() => setAsking(false)}>
              {texts.cancel}
            </button>
          </>
        ) : (
          all.map(renderItem)
        )}
      </div>
    </span>
  );
}
