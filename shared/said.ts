import type { Message } from "./chat.ts";

/**
 * What the user has written in a conversation, newest first.
 * `isAsked` is whether the first message comes from someone else, as in a request of tsukibito.
 */
export function saidIn(messages: Message[], isAsked: boolean): string[] {
  const first = isAsked ? messages.find(({ role }) => role === "user") : undefined;
  return messages
    .flatMap((message) => {
      // What the user has told an expert here comes along with the answer.
      const replies = (message.results ?? []).flatMap(({ replies = [] }) => replies);
      const own = message.role === "user" && message !== first ? [message] : [];
      return [...replies, ...own].map(({ text }) => text);
    })
    .filter((text) => text.trim())
    .reverse();
}
