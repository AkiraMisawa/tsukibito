import { appendFileSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  applyChatEvent,
  emptyChat,
  type ChatEvent,
  type ChatState,
  type ChatSummary,
} from "../../shared/chat.ts";
import { readIfExists } from "../files.ts";
import type { GraphData } from "../graphStore.ts";

const SAVED = ["model", "message", "steps", "used"] as const;

/** What is left of a conversation when it is opened again */
export type SavedEvent = Extract<ChatEvent, { type: (typeof SAVED)[number] }>;

type Line = SavedEvent & {
  /** ISO 8601 */
  at: string;
  /** Stands for the data of a graph, which the app keeps in a file of its own */
  graphId?: string;
};

type ReadGraph = (graphId: string) => GraphData | null;

const EXTENSION = ".jsonl";

export function isSaved(event: ChatEvent): event is SavedEvent {
  return SAVED.some((type) => type === event.type);
}

/**
 * Conversations as the user saw them, with one event in each line of a file. The SDK keeps its own
 * record of what the model saw, but the form of that is not documented.
 */
export class SavedChats {
  readonly #directory: string;
  /** What the list shows, as long as a file hasn't changed. null for one without a message */
  readonly #summaries = new Map<string, { changedAt: number; summary: ChatSummary | null }>();

  constructor(directory: string) {
    this.#directory = directory;
    mkdirSync(directory, { recursive: true });
  }

  add(id: string, event: SavedEvent, graphId?: string): void {
    const line: Line = { at: new Date().toISOString(), ...event, graphId };
    if (line.type === "message" && line.message.graph && graphId) {
      line.message = { ...line.message, graph: { ...line.message.graph, csv: "" } };
    }
    appendFileSync(this.#path(id), `${JSON.stringify(line)}\n`);
  }

  /** Returns null if the conversation doesn't exist. */
  read(id: string, readGraph: ReadGraph = () => null): SavedEvent[] | null {
    const lines = this.#lines(id);
    if (!lines) return null;
    return lines.map(({ at: _, graphId, ...event }) => {
      if (event.type !== "message" || !event.message.graph || !graphId) return event;
      const graph = { ...event.message.graph, ...readGraph(graphId) };
      return { ...event, message: { ...event.message, graph } };
    });
  }

  /** Conversations without any message are left out. */
  list(): ChatSummary[] {
    return readdirSync(this.#directory).flatMap((name) => {
      const id = name.slice(0, -EXTENSION.length);
      const changedAt = statSync(this.#path(id)).mtimeMs;
      const known = this.#summaries.get(id);
      const summary = known?.changedAt === changedAt ? known.summary : this.#summarize(id);
      this.#summaries.set(id, { changedAt, summary });
      return summary ?? [];
    });
  }

  delete(id: string): void {
    rmSync(this.#path(id), { force: true });
    this.#summaries.delete(id);
  }

  #summarize(id: string): ChatSummary | null {
    const lines = this.#lines(id) ?? [];
    const messages = lines.filter((line) => line.type === "message");
    const [first, last] = [messages[0], messages.at(-1)];
    if (!first || !last) return null;
    const { text, files = [] } = first.message;
    return { id, title: text || files.join(", "), updatedAt: last.at, startedAt: lines[0]!.at };
  }

  #lines(id: string): Line[] | null {
    // If the computer went off while a line was being written, that line has no end.
    const lines = readIfExists(this.#path(id))?.split("\n").slice(0, -1);
    return lines?.map((line) => JSON.parse(line)) ?? null;
  }

  #path(id: string): string {
    // The id can come from an address in the browser.
    return join(this.#directory, `${id.replaceAll(/[^\w-]/g, "_")}${EXTENSION}`);
  }
}

export function restore(events: SavedEvent[]): ChatState {
  return events.reduce(applyChatEvent, emptyChat);
}
