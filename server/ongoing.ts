import type { Brief } from "../shared/brief.ts";
import type { TalkPart } from "../shared/chat.ts";
import { localDay } from "../shared/days.ts";
import { readIfExists, writeJson } from "./files.ts";

/** What tsukibito told the user at the beginning of a day */
export type Told = {
  brief: Brief;
  /** What the model hears of it */
  lines: string[];
};

/** A conversation of the SDK, and the day on which it began */
type Part = Pick<TalkPart, "day"> & {
  id: string;
  /** Only the first part of a day has it */
  told?: Told;
};

/**
 * The conversation with tsukibito that goes on from day to day. The SDK has one conversation for each
 * day, or for each topic if the user begins another one, so that the model doesn't get everything.
 */
export class Ongoing {
  readonly #path: string;
  /** The first one first */
  #parts: Part[];

  constructor(path: string) {
    this.#path = path;
    this.#parts = JSON.parse(readIfExists(path) ?? "[]");
  }

  get last(): Part | undefined {
    return this.#parts.at(-1);
  }

  get(id: string): Part | undefined {
    return this.#parts.find((part) => part.id === id);
  }

  numberOf(id: string): number {
    return this.#parts.findIndex((part) => part.id === id);
  }

  /** What was said before a part */
  before(id: string): Part | undefined {
    return this.#parts[this.numberOf(id) - 1];
  }

  add(id: string, told?: Told): void {
    this.#parts.push({ id, day: localDay(new Date()), told });
    this.#save();
  }

  /** Returns whether it was a part. */
  remove(id: string): boolean {
    const isPart = this.get(id) !== undefined;
    this.#parts = this.#parts.filter((part) => part.id !== id);
    if (isPart) this.#save();
    return isPart;
  }

  #save(): void {
    writeJson(this.#path, this.#parts);
  }
}
