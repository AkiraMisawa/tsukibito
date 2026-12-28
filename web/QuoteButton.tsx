import { useContext, useEffect, useState, type RefObject } from "react";
import { useTexts } from "./language.ts";
import { ReplyContext, type Said } from "./replies.ts";

const GAP_PX = 8;
/** What the button takes at most, so that it stays on the screen */
const WIDTH_PX = 160;

type Marked = { said: Said; left: number; top: number };

type Props = {
  within: RefObject<HTMLElement | null>;
  label?: string;
};

/** Lets the user reply to the words that they have marked in what someone has said or written. */
export function QuoteButton({ within, label }: Props) {
  const reply = useContext(ReplyContext);
  const texts = useTexts().replies;
  const [marked, setMarked] = useState<Marked | null>(null);

  useEffect(() => {
    if (!reply) return;
    const look = () => setMarked(readMarked(within.current));
    document.addEventListener("selectionchange", look);
    // It stays with the words, whatever is scrolled.
    document.addEventListener("scroll", look, true);
    return () => {
      document.removeEventListener("selectionchange", look);
      document.removeEventListener("scroll", look, true);
    };
  }, [reply]);

  if (!reply || !marked) return null;
  const { said, left, top } = marked;
  return (
    <button
      type="button"
      className="main quote-button"
      style={{ left, top }}
      onPointerDown={(event) => {
        // A click would come only after the words have lost their mark.
        event.preventDefault();
        getSelection()?.removeAllRanges();
        reply(said);
      }}
    >
      {label ?? texts.quote}
    </button>
  );
}

/** The marked words, if one person has said all of them */
function readMarked(conversation: HTMLElement | null): Marked | null {
  const selection = getSelection();
  const text = selection?.toString().trim();
  if (!selection || !text) return null;
  const [line, other] = [selection.anchorNode, selection.focusNode].map((node) =>
    node?.parentElement?.closest<HTMLElement>("[data-said]"),
  );
  if (!line || line !== other || !conversation?.contains(line)) return null;
  const { left, bottom } = selection.getRangeAt(0).getBoundingClientRect();
  return {
    said: { ...(JSON.parse(line.dataset.said!) as Omit<Said, "text">), text },
    left: Math.max(0, Math.min(left, innerWidth - WIDTH_PX)),
    top: bottom + GAP_PX,
  };
}
