import { createContext } from "react";

/** Something in a conversation that the user can reply to */
export type Said = {
  /** All of it, in Markdown, or the words that the user has marked */
  text: string;
  /** Who has said it */
  name: string;
  /** The request in which an expert has said it. null if the conversation itself is with them */
  request: string | null;
};

/** Begins a reply. null where there is nobody to reply to */
export const ReplyContext = createContext<((said: Said) => void) | null>(null);
