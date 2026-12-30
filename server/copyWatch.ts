import type { ChangedCopy } from "../shared/chat.ts";

/** A copy as it is now. See `ChangedFiles` */
export type ComparedCopy = ChangedCopy & { tree: string; isChanged: boolean };

/**
 * Finds out what is different in the copies of conversations, one comparison at a time for each of
 * them. Commands and edits can end faster than Git compares a large repository.
 */
export class CopyWatch {
  readonly #compare: (chatId: string) => Promise<ComparedCopy[]>;
  readonly #show: (chatId: string, copies: ComparedCopy[]) => void;
  /** What is being compared. `again` is whether something has changed since that began */
  readonly #running = new Map<string, { again: boolean; ended: Promise<void> }>();

  constructor(
    compare: (chatId: string) => Promise<ComparedCopy[]>,
    show: (chatId: string, copies: ComparedCopy[]) => void,
  ) {
    this.#compare = compare;
    this.#show = show;
  }

  /** Called when a conversation can have changed its copies, or when someone begins to look at it. */
  look(chatId: string): void {
    const running = this.#running.get(chatId);
    if (running) running.again = true;
    else this.#running.set(chatId, { again: false, ended: this.#run(chatId) });
  }

  async #run(chatId: string): Promise<void> {
    try {
      this.#show(chatId, await this.#compare(chatId));
    } catch (error) {
      // A command can delete a file while Git reads it. What is shown stays until the next time.
      console.error("Could not compare the copies of a conversation", error);
    }
    const { again } = this.#running.get(chatId)!;
    this.#running.delete(chatId);
    if (again) this.look(chatId);
  }

  /** Called before the copies of a conversation are deleted, because Git must not read them any more then. */
  async forget(chatId: string): Promise<void> {
    for (let running = this.#running.get(chatId); running; running = this.#running.get(chatId)) {
      running.again = false;
      await running.ended;
    }
  }

  /** Waits until nothing is compared any more. */
  async stop(): Promise<void> {
    while (this.#running.size > 0) await Promise.all([...this.#running.values()].map(({ ended }) => ended));
  }
}
