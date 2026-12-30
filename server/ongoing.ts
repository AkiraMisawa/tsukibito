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

/** After such a pause, hardly any provider still has the conversation, so all of it is charged in full again. */
const PAUSE_MS = 30 * 60_000;
/** From here on, that costs more than an extract, and what the model then has to look up */
const LONG = 20_000;

/** A conversation of the SDK, and the day on which it began */
type Part = Pick<TalkPart, "day"> & {
  id: string;
  /** Only the first part of a day has it */
  told?: Told;
  /** The first part of the day or the topic, if this one goes on with it after a pause */
  topic?: string;
  /** How many tokens the model got and wrote last, and when (in milliseconds) */
  used?: { tokens: number; at: number };
};

const topicOf = ({ id, topic = id }: Part) => topic;

/**
 * The conversation with tsukibito that goes on from day to day. The SDK has one conversation for each
 * day, or for each topic if the user begins another one, so that the model doesn't get everything.
 * After a pause it has another one for the same topic, which the user doesn't notice.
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

  /** All parts of the same topic, the first one first. Empty if it is no part */
  topicOf(id: string): Part[] {
    const part = this.get(id);
    return part ? this.#parts.filter((each) => topicOf(each) === topicOf(part)) : [];
  }

  /** The same for all parts of a topic */
  numberOf(id: string): number {
    const [first] = this.topicOf(id);
    return first ? this.#parts.indexOf(first) : -1;
  }

  /** The last part of the topic before */
  before(id: string): Part | undefined {
    return this.#parts[this.numberOf(id) - 1];
  }

  add(id: string, told?: Told): void {
    this.#push({ id, told });
  }

  /** Has the topic of the last part go on in another one. */
  goOnIn(id: string): void {
    this.#push({ id, topic: topicOf(this.last!) });
  }

  #push(part: Omit<Part, "day">): void {
    this.#parts.push({ ...part, day: localDay(new Date()) });
    this.#save();
  }

  /** Called when the model has got the conversation. */
  note(id: string, tokens: number): void {
    const part = this.get(id);
    if (!part) return;
    part.used = { tokens, at: Date.now() };
    this.#save();
  }

  /** Whether an extract costs less by now than to go on. The next day gets one anyway */
  isTooLong({ day, used }: Part): boolean {
    if (!used || day !== localDay(new Date())) return false;
    return used.tokens > LONG && Date.now() - used.at >= PAUSE_MS;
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
