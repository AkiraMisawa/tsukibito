import { useState, type KeyboardEvent, type RefObject } from "react";
import { isEnter } from "./enter.ts";
import { useTexts } from "./language.ts";

type Props = {
  at: number;
  total: number;
  field: RefObject<HTMLInputElement | null>;
  /** Called with the number that the user has typed */
  onGo: (number: number) => void;
  /** Goes back to the differences. */
  onBack: () => void;
};

/** Which change the user is at. They type another number to go there */
export function ChangeNumber({ at, total, field, onGo, onBack }: Props) {
  const texts = useTexts().changes;
  const [typed, setTyped] = useState<string | null>(null);
  const shown = typed ?? String(at);

  function onKeyDown(event: KeyboardEvent) {
    const isDone = isEnter(event);
    if (!isDone && event.key !== "Escape") return;
    // Escape would close the pane.
    event.preventDefault();
    // An IME can give full-width digits.
    const number = Number.parseInt(shown.normalize("NFKC"), 10);
    if (isDone && number >= 0) onGo(number);
    else onBack();
  }

  return (
    <span className="change-number">
      {texts.change}{" "}
      <input
        ref={field}
        inputMode="numeric"
        autoComplete="off"
        aria-label={texts.goTo}
        value={shown}
        style={{ width: `${Math.max(shown.length, String(total).length) + 1}ch` }}
        onFocus={({ target }) => target.select()}
        onChange={({ target }) => setTyped(target.value)}
        onBlur={() => setTyped(null)}
        onKeyDown={onKeyDown}
      />{" "}
      {texts.of(total)}
    </span>
  );
}
