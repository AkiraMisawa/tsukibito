import { useEffect, useState, type RefObject } from "react";
import type { OpenPart } from "../shared/inquiries.ts";
import { shortened } from "../shared/plainText.ts";
import type { ReadCells } from "./copying.ts";
import { Offer, PART_LENGTH, type Part } from "./parts.ts";
import { useOffer } from "./useOffer.ts";

/**
 * What stands beside the conversation, which the user can call "this". It goes along with a message
 * unless they take it out.
 */
export function usePointed(isOpen: boolean) {
  const [offer] = useState(() => new Offer());
  /** What the user has taken out, until something else is open */
  const [leftOut, setLeftOut] = useState<string | null>(null);
  /** What was open until a moment ago and covered the conversation, so that the user can write about it only now */
  const [closed, setClosed] = useState<{ part: Part; isAdded: boolean } | null>(null);
  const isAdded = ({ file }: Part) => (isOpen ? file.path !== leftOut : !!closed?.isAdded);
  const read = () => (isOpen ? (offer.get()?.() ?? null) : (closed?.part ?? null));

  return {
    offer,
    read,
    isAdded,
    add: () => (isOpen ? setLeftOut(null) : setClosed(closed && { ...closed, isAdded: true })),
    takeOut: () => (isOpen ? setLeftOut(read()?.file.path ?? null) : setClosed(closed && { ...closed, isAdded: false })),
    /** Whoever closes it says whether it has covered the conversation. */
    close(hasCovered: boolean) {
      const part = read();
      setClosed(hasCovered && part ? { part, isAdded: false } : null);
    },
    /** What goes along with a message */
    get added(): OpenPart[] {
      const part = read();
      if (!part || !isAdded(part)) return [];
      const { file, text } = part;
      return [{ open: file.path, title: file.title, ...(text && { text: shortened(text, PART_LENGTH) }) }];
    },
    /** Once a message is sent, only what is still open can be meant again. */
    drop: () => setClosed(null),
  };
}

export type Pointed = ReturnType<typeof usePointed>;

type Pointing = {
  offer: Offer;
  /** See `OpenPart` */
  open: string;
  title: string;
  /** Shows it */
  view: RefObject<HTMLElement | null>;
};

/** Tells the conversation what stands beside it, and what is selected there. Returns what gets selected cells. */
export function usePointer({ offer, open, title, view }: Pointing): (read: ReadCells) => void {
  const select = useOffer({ offer, place: { file: { path: open, title }, writer: null }, text: open, view });
  useEffect(() => () => offer.set(null), []);
  return select;
}

/** Whether what stands beside a conversation covers it, for which there is no room */
export const isCovering = (pane: Element) => getComputedStyle(pane).position === "absolute";
