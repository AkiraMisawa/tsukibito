import type { ChatSummary, Message } from "../shared/chat.ts";
import { normalize, wordsOf } from "../shared/words.ts";
import type { Engine } from "./engine.ts";

const EXCERPT_BEFORE = 20;
const EXCERPT_LENGTH = 80;

type CachedText = { updatedAt: string; text: string };

/** Lists and searches saved conversations without opening them. */
export class History {
  readonly #engine: Engine;
  readonly #texts = new Map<string, CachedText>();

  constructor(engine: Engine) {
    this.#engine = engine;
  }

  /** Newest first. Conversations without any message are left out. */
  async list(): Promise<ChatSummary[]> {
    const chats = await this.#engine.chats();
    return chats.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  /**
   * Finds the conversations that contain every word of the query.
   * `label` returns text to search in addition to the messages.
   */
  async search(query: string, label: (id: string) => string): Promise<ChatSummary[]> {
    const words = wordsOf(query);
    const chats = await this.list();
    const found = await Promise.all(
      chats.map(async (chat) => {
        const text = `${await this.#text(chat)} ${label(chat.id)}`.trim();
        const target = normalize(text);
        if (!words.every((word) => target.includes(word))) return null;
        return { ...chat, excerpt: excerpt(text, target.indexOf(words[0] ?? "")) };
      }),
    );
    return found.filter((chat) => chat !== null);
  }

  /** Without the data of graphs */
  read(id: string): Promise<Message[]> {
    return this.#engine.read(id);
  }

  async #text({ id, updatedAt }: ChatSummary): Promise<string> {
    const cached = this.#texts.get(id);
    if (cached?.updatedAt === updatedAt) return cached.text;

    const messages = await this.read(id);
    const text = messages.map((message) => message.text.replace(/\s+/g, " ")).join(" ");
    this.#texts.set(id, { updatedAt, text });
    return text;
  }
}

function excerpt(text: string, index: number): string {
  // Normalizing can shift positions a little, which doesn't matter for an excerpt.
  const start = Math.max(0, index - EXCERPT_BEFORE);
  const end = start + EXCERPT_LENGTH;
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}
