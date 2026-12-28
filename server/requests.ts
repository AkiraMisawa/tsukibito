import type { PendingReplies, RequestOrigin } from "../shared/chat.ts";
import type { Problem } from "../shared/problems.ts";
import type { Steps } from "../shared/steps.ts";
import { readIfExists, writeJson } from "./files.ts";
import type { Outgoing } from "./outbox.ts";

/** What work that began by itself keeps to */
export type Limits = Pick<Outgoing, "maxTokens" | "byHand">;

export type RequestRecord = {
  /** Expert id. null if tsukibito does it itself, which it only does in a project */
  expert: string | null;
  /** Given by tsukibito. Requests the user started directly have none */
  title?: string;
  /** Set when tsukibito made the request, or whoever is in charge of the one that it helps with */
  askedBy?: RequestOrigin;
  /** The conversation that gets the result */
  reportTo?: string;
  /** Whether that conversation knows that the expert ended without a result */
  told?: boolean;
  /** What the user has said to the expert in a conversation of tsukibito, which shows it with the answer */
  replies?: PendingReplies;
  /** Set if whoever has asked goes on after the result. Results with the same value go to them together */
  followUp?: string;
  /** What they keep to when they go on */
  limits?: Limits;
  /** Whether the user has deleted the conversation in `askedBy` */
  askerGone?: boolean;
  /** When it was made (ISO 8601), if that was before its conversation began */
  askedAt?: string;
  /** Set if it started by itself. The id of the trigger */
  trigger?: string;
  /** Set if the review agent began by itself */
  automatic?: boolean;
  /** Whether the expert begins by itself with what is new on its pull requests */
  onComments?: boolean;
  /** Names the folder with its copies of repositories, if the expert has any */
  workspace?: string;
  /** Why it ended early */
  problem?: Problem;
  /** Whether it ended without the user having seen it, also in the conversation that made it */
  unread?: boolean;
  /** Whether the user hasn't opened it since it ended */
  unopened?: boolean;
  /** Whether the user has put it away */
  tidied?: boolean;
  /** Whether the user has ended the last reply */
  stopped?: boolean;
  /** One line of what the expert has written last */
  gist?: string;
  steps?: Steps;
  done: boolean;
  /** One line */
  conclusion?: string;
};

/**
 * How a request ended the last time doesn't count any more once it goes on. The steps do as long as
 * it wasn't done.
 */
export function goOn(record: RequestRecord): RequestRecord {
  return {
    ...record,
    ...{ done: false, stopped: undefined, problem: undefined, gist: undefined },
    ...{ unread: undefined, unopened: undefined, tidied: undefined },
    steps: record.done ? undefined : record.steps,
  };
}

/** What we know about requests to experts, by conversation id. The SDK keeps the conversations. */
export class Requests {
  readonly #path: string;
  readonly #records: Map<string, RequestRecord>;

  constructor(path: string) {
    this.#path = path;
    this.#records = new Map(Object.entries(JSON.parse(readIfExists(path) ?? "{}")));
  }

  get all(): [id: string, record: RequestRecord][] {
    return [...this.#records];
  }

  get(id: string): RequestRecord | undefined {
    return this.#records.get(id);
  }

  /** The request that this one helps with */
  threadOf(id: string): string | undefined {
    const asker = this.#records.get(id)?.askedBy?.chatId;
    return asker !== undefined && this.#records.has(asker) ? asker : undefined;
  }

  /** The requests that help with this one */
  helpersOf(id: string): string[] {
    if (!this.#records.has(id)) return [];
    return this.all.flatMap(([each, { askedBy }]) => (askedBy?.chatId === id ? each : []));
  }

  /** The conversations of a thread: its own, and those of its parts */
  withHelpers(id: string): string[] {
    return [id, ...this.helpersOf(id)];
  }

  set(id: string, record: RequestRecord): void {
    this.#records.set(id, record);
    this.#save();
  }

  delete(id: string): void {
    if (this.#records.delete(id)) this.#save();
  }

  #save(): void {
    writeJson(this.#path, Object.fromEntries(this.#records));
  }
}
