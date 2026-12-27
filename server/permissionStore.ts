import { readIfExists, writeJson } from "./files.ts";

type Saved = {
  /** The scopes that the user has allowed for a whole conversation, by its id */
  conversations: Record<string, string[]>;
};

/**
 * What the user has allowed for longer than one call. It is in words of the app, not of an SDK, so
 * that it means the same after every update.
 */
export class PermissionStore {
  readonly #path: string;
  readonly #saved: Saved;

  constructor(path: string) {
    this.#path = path;
    this.#saved = JSON.parse(readIfExists(path) ?? '{ "conversations": {} }');
  }

  has(chatId: string, scope: string): boolean {
    return this.#saved.conversations[chatId]?.includes(scope) ?? false;
  }

  add(chatId: string, scope: string): void {
    const { conversations } = this.#saved;
    conversations[chatId] = [...new Set([...(conversations[chatId] ?? []), scope])];
    writeJson(this.#path, this.#saved);
  }

  /** Called when a conversation is deleted. */
  forget(chatId: string): void {
    if (!this.#saved.conversations[chatId]) return;
    delete this.#saved.conversations[chatId];
    writeJson(this.#path, this.#saved);
  }
}
