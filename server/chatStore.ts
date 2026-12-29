import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readIfExists, writeJson } from "./files.ts";

/** Keeps what doesn't fit into the messages of the SDKs, in one folder per conversation. */
export class ChatStore<T> {
  readonly #directory: string;

  constructor(directory: string) {
    this.#directory = directory;
  }

  /** Returns the id to read it with. */
  save(chatId: string, data: T, id: string = randomUUID()): string {
    mkdirSync(join(this.#directory, chatId), { recursive: true });
    writeJson(this.#path(chatId, id), data);
    return id;
  }

  read(chatId: string, id: string): T | null {
    if (![chatId, id].every((each) => /^[\w-]+$/.test(each))) return null;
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
