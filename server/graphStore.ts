import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readIfExists, writeJson } from "./files.ts";

export type GraphData = {
  csv: string;
  /** When the app read it from its address (ISO 8601). Not set if the AI wrote it */
  readAt?: string;
};

/** Keeps the data of graphs in one folder per conversation. The SDK cuts long results of tools. */
export class GraphStore {
  readonly #directory: string;

  constructor(directory: string) {
    this.#directory = directory;
  }

  /** Returns an id to read the data with. */
  save(chatId: string, data: GraphData): string {
    const id = randomUUID();
    mkdirSync(join(this.#directory, chatId), { recursive: true });
    writeJson(this.#path(chatId, id), data);
    return id;
  }

  read(chatId: string, id: string): GraphData | null {
    if (!/^[\w-]+$/.test(id)) return null;
    const text = readIfExists(this.#path(chatId, id));
    return text === null ? null : JSON.parse(text);
  }

  delete(chatId: string): void {
    rmSync(join(this.#directory, chatId), { recursive: true, force: true });
  }

  #path(chatId: string, id: string): string {
    return join(this.#directory, chatId, `${id}.json`);
  }
}
