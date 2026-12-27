import { localDay } from "../shared/days.ts";
import type { Requests } from "./requests.ts";
import type { Triggers } from "./triggers.ts";
import type { UsageLog } from "./usageLog.ts";

type Sources = {
  requests: Requests;
  triggers: Triggers;
  usage: UsageLog;
  /** How many tokens it may use per day */
  limit: () => number;
  /** Whether a conversation is about this kind of work */
  includes: (chatId: string) => boolean;
};

/** What one kind of work that begins by itself may use per day, all of it together */
export class DailyTokens {
  readonly #from: Sources;

  constructor(sources: Sources) {
    this.#from = sources;
  }

  /** Whether more of it may begin */
  mayStart(now = new Date()): boolean {
    return !this.#from.triggers.paused && this.#spent(now) < this.#from.limit();
  }

  /** The number of tokens per day, if it is used up */
  usedUp(now = new Date()): number | null {
    const limit = this.#from.limit();
    return this.#spent(now) >= limit ? limit : null;
  }

  #spent(now: Date): number {
    const { usage, requests, includes } = this.#from;
    const today = localDay(now);
    // Without its conversation, nobody knows what a run was for. Then it counts, to be safe.
    return usage
      .read(today.slice(0, "yyyy-mm".length))
      .filter(({ day, automatic, chatId }) => day === today && automatic && (!requests.get(chatId) || includes(chatId)))
      .reduce((sum, { input, output }) => sum + input + output, 0);
  }
}
