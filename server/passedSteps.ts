import { randomUUID } from "node:crypto";
import type { Passed } from "../shared/permissions.ts";
import { readIfExists, writeJson } from "./files.ts";

/** The user looks at what has happened lately, and each entry can hold a whole input. */
const MOST = 200;

/** What went ahead without a question because the judge let it pass, so that the user can check that */
export class PassedSteps {
  readonly #path: string;
  /** Oldest first */
  #all: Passed[];

  constructor(path: string) {
    this.#path = path;
    this.#all = JSON.parse(readIfExists(path) ?? "[]");
  }

  /** Newest first */
  list(): Passed[] {
    return this.#all.toReversed();
  }

  count(chatId: string): number {
    return this.#all.filter((passed) => passed.chatId === chatId).length;
  }

  add(passed: Pick<Passed, "chatId" | "step" | "reason">): void {
    this.#save([...this.#all, { id: randomUUID(), at: new Date().toISOString(), ...passed }].slice(-MOST));
  }

  /** Called when a conversation is deleted. */
  forget(chatId: string): void {
    const others = this.#all.filter((passed) => passed.chatId !== chatId);
    if (others.length < this.#all.length) this.#save(others);
  }

  #save(all: Passed[]): void {
    this.#all = all;
    writeJson(this.#path, all);
  }
}
