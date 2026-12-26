import type { CopilotClient, SessionEvent } from "@github/copilot-sdk";
import type { ChatSummary, Message } from "../shared/chat.ts";
import { eventTranslator, restoreChat } from "./events.ts";

const EXCERPT_BEFORE = 20;
const EXCERPT_LENGTH = 80;

type CachedText = { updatedAt: string; text: string };

/** Lists and searches saved conversations without opening them. */
export class History {
  readonly #client: CopilotClient;
  readonly #texts = new Map<string, CachedText>();

  constructor(client: CopilotClient) {
    this.#client = client;
  }

  /** Newest first. Conversations without any message are left out. */
  async list(): Promise<ChatSummary[]> {
    const sessions = await this.#client.listSessions();
    return sessions
      .filter((session) => session.summary)
      .sort((a, b) => b.modifiedTime.getTime() - a.modifiedTime.getTime())
      .map((session) => ({
        id: session.sessionId,
        title: session.summary!,
        updatedAt: session.modifiedTime.toISOString(),
      }));
  }

  /**
   * Finds the conversations that contain every word of the query.
   * `label` returns text to search in addition to the messages.
   */
  async search(query: string, label: (id: string) => string): Promise<ChatSummary[]> {
    const words = normalize(query).split(/\s+/).filter(Boolean);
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
  async read(id: string): Promise<Message[]> {
    return restoreChat(await this.#events(id), eventTranslator(() => null)).messages;
  }

  async #text({ id, updatedAt }: ChatSummary): Promise<string> {
    const cached = this.#texts.get(id);
    if (cached?.updatedAt === updatedAt) return cached.text;

    const messages = await this.read(id);
    const text = messages.map((message) => message.text.replace(/\s+/g, " ")).join(" ");
    this.#texts.set(id, { updatedAt, text });
    return text;
  }

  async #events(sessionId: string): Promise<SessionEvent[]> {
    const events: SessionEvent[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await this.#client.rpc.sessions.readPersistedEvents({ sessionId, cursor });
      events.push(...page.events);
      if (!page.hasMore) return events;
      cursor = page.cursor;
    }
  }
}

/** Makes full-width and half-width characters, and upper and lower case, compare as equal. */
function normalize(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}

function excerpt(text: string, index: number): string {
  // Normalizing can shift positions a little, which doesn't matter for an excerpt.
  const start = Math.max(0, index - EXCERPT_BEFORE);
  const end = start + EXCERPT_LENGTH;
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}
