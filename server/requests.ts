import type { PendingReplies, RequestOrigin } from "../shared/chat.ts";
import type { ConditionList } from "../shared/conditions.ts";
import type { Problem } from "../shared/problems.ts";
import { isMeant } from "../shared/requestId.ts";
import type { Steps } from "../shared/steps.ts";
import type { Ending } from "../shared/week.ts";
import { readIfExists, writeJson } from "./files.ts";
import type { KeptNotes } from "./lineNotes.ts";
import type { Outgoing } from "./outbox.ts";

/** What work that began by itself keeps to */
export type Limits = Pick<Outgoing, "maxTokens" | "byHand">;

/** Someone who was in charge of a thread before */
export type Former = {
  /** The conversation with them */
  id: string;
  expert: string | null;
  /** How many messages they had got by then. What came later is help for whoever is in charge now */
  until: number;
};

export type RequestRecord = {
  /** Expert id. null if tsukibito does it itself */
  expert: string | null;
  /** Given by tsukibito. Requests the user started directly have none */
  title?: string;
  /** Set when tsukibito made the request, or whoever is in charge of the one that it helps with */
  askedBy?: RequestOrigin;
  /** Set if the user had it begun in another request, but it is no part of that one */
  apart?: boolean;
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
  /** Who was in charge of it before, the first one first */
  former?: Former[];
  /** What its conversation begins with, if someone was in charge before */
  model?: string;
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
  /** When the last reply ended (ISO 8601) */
  settledAt?: string;
  /** One line of what the expert has written last */
  gist?: string;
  steps?: Steps;
  /** What has to hold before its work counts as done, also of work that is over */
  conditions?: ConditionList[];
  lineNotes?: KeptNotes;
  done: boolean;
  /** One line */
  conclusion?: string;
  /** Each time that it was over, the first one first. `Requests` keeps them */
  endings?: Ending[];
};

/**
 * How a request ended the last time doesn't count any more once it goes on. The steps do as long as
 * it wasn't done, and what has to hold and answers to notes also as long as one of its pull requests
 * is open.
 */
export function goOn(record: RequestRecord, isOpen: boolean): RequestRecord {
  const isOver = record.done && !isOpen;
  const { lineNotes } = record;
  return {
    ...record,
    ...{ done: false, stopped: undefined, problem: undefined, gist: undefined },
    ...{ unread: undefined, unopened: undefined, tidied: undefined },
    steps: record.done ? undefined : record.steps,
    conditions: isOver ? record.conditions?.map((list) => ({ ...list, over: true })) : record.conditions,
    lineNotes: isOver && lineNotes ? { ...lineNotes, notes: lineNotes.notes.filter(({ answer }) => !answer) } : lineNotes,
  };
}

const isOver = (record: RequestRecord | undefined) => !!record && (record.done || !!record.tidied);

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

  /** The whole id of a request that a model names, perhaps by a short one */
  idOf(given: string): string {
    return this.all.find(([id]) => isMeant(id, given))?.[0] ?? given;
  }

  /** The request that this one helps with */
  threadOf(id: string): string | undefined {
    const { askedBy, apart } = this.#records.get(id) ?? {};
    return askedBy && !apart && this.#records.has(askedBy.chatId) ? askedBy.chatId : undefined;
  }

  /** The requests that help with this one */
  helpersOf(id: string): string[] {
    if (!this.#records.has(id)) return [];
    return this.all.flatMap(([each]) => (this.threadOf(each) === id ? each : []));
  }

  /** The conversations of a thread: its own, and those of its parts */
  withHelpers(id: string): string[] {
    return [id, ...this.helpersOf(id)];
  }

  set(id: string, record: RequestRecord): void {
    this.#records.set(id, { ...record, endings: this.#endingsOf(id, record) });
    this.#save();
  }

  /** What a week had is still known when a request goes on later, although it isn't done any more then. */
  #endingsOf(id: string, record: RequestRecord): Ending[] | undefined {
    const { endings = [] } = record;
    const wasOver = isOver(this.#records.get(id));
    const last = endings.at(-1);
    const now = new Date().toISOString();
    if (!isOver(record)) return last && !last.until ? endings.with(-1, { ...last, until: now }) : record.endings;
    const { conclusion } = record;
    if (!wasOver) return [...endings, { at: now, conclusion }];
    // Nobody knows when it ended if that was before the app kept it.
    return last && last.conclusion !== conclusion ? endings.with(-1, { ...last, conclusion }) : record.endings;
  }

  /**
   * Puts someone else in charge of a request, in a conversation of its own. The one before keeps its
   * copies of repositories, and is a part from then on. Returns false if there is nothing to keep of
   * it, because whoever had taken over hadn't heard of it yet.
   */
  passOn(id: string, to: Required<Pick<RequestRecord, "expert" | "title" | "model">> & { id: string; until: number }): boolean {
    const { expert, title, model, until } = to;
    const record = this.#records.get(id)!;
    const isKept = until > 0 || !record.former;
    for (const [asked, { askedBy, reportTo, ...rest }] of this.all) {
      if (askedBy?.chatId !== id) continue;
      const next = { askedBy: { ...askedBy, chatId: to.id }, reportTo: reportTo === id ? to.id : reportTo };
      this.#records.set(asked, { ...rest, ...next });
    }
    this.#records.set(to.id, {
      ...{ ...record, expert, title, model, askedAt: new Date().toISOString() },
      former: [...(record.former ?? []), ...(isKept ? [{ id, expert: record.expert, until }] : [])],
      ...{ workspace: undefined, lineNotes: undefined, problem: undefined, stopped: undefined },
    });
    const { askedAt, workspace, gist, conclusion } = record;
    const own = { expert: record.expert, askedAt, workspace, gist, conclusion };
    if (isKept) this.#records.set(id, { ...own, title, askedBy: { chatId: to.id }, done: true });
    else this.#records.delete(id);
    this.#save();
    return isKept;
  }

  delete(id: string): void {
    if (this.#records.delete(id)) this.#save();
  }

  #save(): void {
    writeJson(this.#path, Object.fromEntries(this.#records));
  }
}
