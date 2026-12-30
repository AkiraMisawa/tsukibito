import { useEffect, useMemo, useState } from "react";
import type { ChatSummary, Message } from "../shared/chat.ts";
import { fetchPart } from "./api.ts";

type Former = {
  messages: Message[];
  /** Loads what was said before that. Not set if there is nothing */
  more?: () => void;
  isLoading: boolean;
};

/**
 * What was said in the ongoing conversation before the part on the screen, one part at a time.
 * Without `chatId`, the next message begins a part. Give no chats for another conversation.
 */
export function useFormer(chats: ChatSummary[], chatId: string | null, onError: (error: unknown) => void): Former {
  // An open conversation brings the part before it along.
  const [count, setCount] = useState(chatId ? 0 : 1);
  const [loaded, setLoaded] = useState<Record<string, Message[]>>({});
  // A part that has just begun isn't in the list yet.
  const end = chatId ? (chats.find(({ id }) => id === chatId)?.part?.number ?? 0) : Infinity;
  const parts = chats
    .filter(({ part }) => part && part.number < end)
    .toSorted((a, b) => a.part!.number - b.part!.number)
    // What is one part for the user can be several.
    .filter(({ part }, index, all) => part!.number !== all[index - 1]?.part!.number)
    .map(({ id }) => id);
  const rest = chatId ? parts.slice(0, -1) : parts;
  const shown = count === 0 ? [] : rest.slice(-count);
  const missing = shown.find((id) => !loaded[id]);

  useEffect(() => {
    if (!missing) return;
    fetchPart(missing).then((messages) => setLoaded((all) => ({ ...all, [missing]: messages })), onError);
  }, [missing]);

  const messages = useMemo(() => shown.flatMap((id) => loaded[id] ?? []), [shown.join(" "), loaded]);
  const more = !missing && rest.length > shown.length ? () => setCount((now) => now + 1) : undefined;
  return { messages, more, isLoading: missing !== undefined };
}
