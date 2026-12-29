import { useRef, useState, type KeyboardEvent } from "react";
import { areSame, isNeeded, shortcutNames, usualShortcuts, type ShortcutName } from "../shared/shortcuts.ts";
import { keysOf, MODIFIER_NAME, nameOfKeys } from "./keys.ts";
import { useTexts } from "./language.ts";
import { useShortcuts } from "./shortcuts.ts";

type Props = { name: ShortcutName; label: string; onChange: (value: unknown) => Promise<void> };

/** Shows the keys of a shortcut, takes others by having them pressed, or takes them away */
export function ShortcutControl({ name, label, onChange }: Props) {
  const { items, shortcut: texts } = useTexts().settings;
  const all = useShortcuts();
  const keys = all[name];
  const [recording, setRecording] = useState(false);
  /** Why the keys that the user has pressed can't be used */
  const [refusal, setRefusal] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);

  function stop() {
    setRecording(false);
    setRefusal(null);
  }

  function save(next: string) {
    stop();
    // Without a value it has its usual keys.
    void onChange(areSame(next, usualShortcuts[name]) ? undefined : next);
  }

  function findRefusal(pressed: string | null): string | null {
    if (!pressed) return texts.incomplete(MODIFIER_NAME);
    if (isNeeded(pressed)) return texts.needed(nameOfKeys(pressed));
    const other = shortcutNames.find((other) => other !== name && areSame(all[other], pressed));
    return other ? texts.taken(nameOfKeys(pressed), items[`shortcuts.${other}`].title) : null;
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!recording || event.key === "Tab" || ["Meta", "Control", "Shift", "Alt"].includes(event.key)) return;
    event.preventDefault();
    // Escape would also leave the settings.
    event.stopPropagation();
    if (event.key === "Escape") return stop();
    const pressed = keysOf(event.nativeEvent);
    const refusal = findRefusal(pressed);
    if (refusal) setRefusal(refusal);
    else save(pressed!);
  }

  return (
    <div className="shortcut">
      <button
        ref={button}
        type="button"
        className={recording ? "recording" : undefined}
        aria-label={recording ? undefined : texts.change(label)}
        onClick={() => {
          setRecording(true);
          // Safari doesn't give a button the focus.
          button.current!.focus();
        }}
        onKeyDown={onKeyDown}
        onBlur={stop}
      >
        {recording ? texts.press : keys ? <kbd>{nameOfKeys(keys)}</kbd> : texts.none}
        {!recording && (
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <path d="M4 16l1-4 8.5-8.5 3 3L8 15z" />
          </svg>
        )}
      </button>
      {keys && !recording && (
        <button type="button" className="icon" aria-label={texts.remove(label)} title={texts.removeIt} onClick={() => save("")}>
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
            <path d="M3 5.5h14M8 5V3h4v2M5 5.5l1 11.5h8l1-11.5" />
          </svg>
        </button>
      )}
      {recording && <small className="dim">{texts.pressHint}</small>}
      {refusal && (
        <small className="alert" role="alert">
          {refusal}
        </small>
      )}
    </div>
  );
}
