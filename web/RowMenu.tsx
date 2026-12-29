import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useTexts } from "./language.ts";

/** What can be done with a thread now. null for what can't */
type Props = {
  title: string;
  tidied: boolean;
  onRename: () => void;
  onFinish: (() => void) | null;
  onTidy: (() => void) | null;
  onDelete: () => void;
};

type Item = { text: string; key: string; shown?: string; onPick: () => void };

/** What the user can do with a thread of the list, also with one key each while it is open */
export function RowMenu({ title, tidied, onRename, onFinish, onTidy, onDelete }: Props) {
  const id = useId();
  const { chats: texts, project } = useTexts();
  const { list } = project;
  const menu = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  const items: Item[] = [
    { text: list.rename, key: "r", onPick: pick(onRename) },
    ...(onFinish ? [{ text: texts.finish, key: "d", onPick: pick(onFinish) }] : []),
    ...(onTidy ? [{ text: tidied ? list.getBack : list.putAway, key: "a", onPick: pick(onTidy) }] : []),
  ];
  const deletion: Item = { text: texts.delete, key: "Backspace", shown: "⌫", onPick: () => setAsking(true) };

  function pick(action: () => void) {
    return () => {
      menu.current!.hidePopover();
      action();
    };
  }

  function onKeyDown(event: KeyboardEvent) {
    const { key, ctrlKey, metaKey, altKey } = event;
    if (asking || ctrlKey || metaKey || altKey || !menu.current!.matches(":popover-open")) return;
    const item = [...items, deletion].find((item) => item.key === (key.length === 1 ? key.toLowerCase() : key));
    if (!item) return;
    // Otherwise the field that opens gets the letter.
    event.preventDefault();
    item.onPick();
  }

  const renderItem = ({ text, key, shown = key.toUpperCase(), onPick }: Item, look?: string) => (
    <button key={key} type="button" className={look} aria-label={text} aria-keyshortcuts={key} onClick={onPick}>
      {text}
      <kbd>{shown}</kbd>
    </button>
  );

  return (
    <span onKeyDown={onKeyDown}>
      <button type="button" className="icon" popoverTarget={id} aria-label={list.menu(title)} title={list.menu(title)}>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3 8h.01M8 8h.01M13 8h.01" />
        </svg>
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="group"
        aria-label={list.menu(title)}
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
            <button type="button" className="alert" onClick={pick(onDelete)}>
              {texts.confirmDelete}
            </button>
            <button type="button" autoFocus onClick={() => setAsking(false)}>
              {texts.cancel}
            </button>
          </>
        ) : (
          <>
            {items.map((item) => renderItem(item))}
            {renderItem(deletion, "alert")}
          </>
        )}
      </div>
    </span>
  );
}
