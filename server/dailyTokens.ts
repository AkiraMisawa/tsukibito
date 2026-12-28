import { localDay } from "../shared/days.ts";
import type { UsageRecord } from "../shared/usage.ts";
import type { Triggers } from "./triggers.ts";
import type { UsageLog } from "./usageLog.ts";

type Sources = {
  triggers: Triggers;
  usage: UsageLog;
  /** How many tokens it may use per day */
  limit: () => number;
  /** Whether what began by itself was this kind of work */
  includes: (record: UsageRecord) => boolean;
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
    const { usage, includes } = this.#from;
    const today = localDay(now);
    return usage
      .read(today.slice(0, "yyyy-mm".length))
      .filter((record) => record.day === today && record.automatic && includes(record))
      .reduce((sum, { input, output }) => sum + input + output, 0);
  }
}
