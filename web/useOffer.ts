import { useEffect, useEffectEvent, useRef, type RefObject } from "react";
import type { ReadCells } from "./copying.ts";
import type { Offer, Part } from "./parts.ts";

/** The name of the mark in style.css */
const OFFERED = "offered";

type Options = {
  offer: Offer;
  /** The file, or a page of the app. null if nothing in it can be added now */
  place: Pick<Part, "file" | "writer"> | null;
  /** The text in which the user can mark words */
  text: string | null | undefined;
  /** Shows the file */
  view: RefObject<HTMLElement | null>;
};

/**
 * Offers a file for the next message, or what the user selects in it. Marked words stay offered when
 * the user goes on to the message, where the browser forgets them. Returns what gets selected cells.
 */
export function useOffer({ offer, place, text, view }: Options): (read: ReadCells) => void {
  const words = useRef("");
  const cells = useRef<ReadCells>(null);

  const update = useEffectEvent(() => {
    offer.set(place && (() => ({ ...place, text: words.current, ...(!words.current && cells.current?.()) })));
  });
  useEffect(() => update(), [JSON.stringify(place)]);

  function mark(marked: string, range?: Range) {
    if (!marked && !words.current) return;
    words.current = marked;
    if (range) CSS.highlights.set(OFFERED, new Highlight(range));
    else CSS.highlights.delete(OFFERED);
    update();
  }

  useEffect(() => {
    const look = () => {
      const selection = getSelection()!;
      const { anchorNode, focusNode } = selection;
      if (!view.current?.contains(anchorNode)) return;
      const marked = view.current.contains(focusNode) ? selection.toString().trim() : "";
      mark(marked, marked ? readRange(selection, view.current) : undefined);
    };
    document.addEventListener("selectionchange", look);
    return () => {
      document.removeEventListener("selectionchange", look);
      // They may stand elsewhere in the next text, or nowhere.
      mark("");
    };
  }, [text]);

  return (read) => {
    cells.current = read;
    update();
  };
}

/** Where the marked words stand. Code is drawn in a tree of its own, of which the selection tells only when asked. */
function readRange(selection: Selection, view: HTMLElement): Range {
  const shadowRoots = [...view.querySelectorAll("diffs-container")].flatMap(({ shadowRoot }) => shadowRoot ?? []);
  const { startContainer, startOffset, endContainer, endOffset } = selection.getComposedRanges({ shadowRoots })[0]!;
  const range = new Range();
  range.setStart(startContainer, startOffset);
  range.setEnd(endContainer, endOffset);
  return range;
}
