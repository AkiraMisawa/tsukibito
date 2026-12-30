import { useSyncExternalStore, type ReactNode } from "react";
import { useTexts } from "./language.ts";
import { isIn, Offer, readable, type Part } from "./parts.ts";

const NOTHING = new Offer();

type Props = {
  parts: Part[];
  offer?: Offer;
  onAdd: (part: Part) => void;
  onRemove: (part: Part) => void;
  /** Who gets the message */
  children: ReactNode;
};

/** What the user has added to the message from files of the project, and what they could add */
export function PartList({ parts, offer = NOTHING, onAdd, onRemove, children }: Props) {
  const texts = useTexts().parts;
  const offered = useSyncExternalStore(offer.subscribe, offer.get)?.();
  return (
    <>
      {parts.map((part, index) => (
        <li key={index} className="file part" title={part.lines ? part.text : readable(part.text)}>
          <PartName part={part} />
          <button type="button" aria-label={texts.remove(part.file.title)} onClick={() => onRemove(part)}>
            ×
          </button>
        </li>
      ))}
      {offered && !isIn(parts, offered) && (
        <li>
          <OfferButton offer={offer} onAdd={onAdd} />
        </li>
      )}
      {children && <li>{children}</li>}
    </>
  );
}

/** Adds the open file, or what is selected in it, to the message. */
export function OfferButton({ offer, onAdd }: { offer: Offer; onAdd: (part: Part) => void }) {
  const texts = useTexts().parts;
  const read = useSyncExternalStore(offer.subscribe, offer.get);
  if (!read) return null;
  return (
    <button
      type="button"
      className="file part offer"
      title={texts.add}
      onClick={() => onAdd(read())}
    >
      <span aria-hidden="true">＋</span>
      <PartName part={read()} />
    </button>
  );
}

function PartName({ part: { file, lines, text, name = text } }: { part: Part }) {
  // Code isn't Markdown. What is new and what is gone shows when the mouse is on it.
  const shown = lines ? text.replace(/^[-+ ]\s*/gm, "") : name && readable(name);
  return (
    <span className="part-name">
      <b>{file.title}</b>
      {shown && `: ${shown}`}
    </span>
  );
}
