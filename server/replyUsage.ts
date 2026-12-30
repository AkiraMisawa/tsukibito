import { join } from "node:path";
import { addUsage, type Usage } from "../shared/chat.ts";
import { ChatStore } from "./chatStore.ts";

/** The name of the only thing that is kept of a conversation */
const REPLIES = "replies";

/** What each reply has used, by its number (see `countReplies`). The SDKs keep only the total of a conversation. */
export class ReplyUsage {
  readonly #store: ChatStore<Record<number, Usage>>;

  constructor(home: string) {
    this.#store = new ChatStore(join(home, "reply-usage"));
  }

  add(chatId: string, reply: number, usage: Usage): void {
    const replies = this.#store.read(chatId, REPLIES) ?? {};
    const before = replies[reply];
    replies[reply] = before ? addUsage(before, usage) : usage;
    this.#store.save(chatId, replies, REPLIES);
  }

  /** null if nothing is known of it, such as of replies from before the app noted this */
  of(chatId: string, reply: number): Usage | null {
    return this.#store.read(chatId, REPLIES)?.[reply] ?? null;
  }

  forget(chatId: string): void {
    this.#store.delete(chatId);
  }
}
