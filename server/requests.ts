import type { RequestOrigin } from "../shared/chat.ts";
import type { Problem } from "../shared/problems.ts";
import { readIfExists, writeJson } from "./files.ts";

export type RequestRecord = {
  /** Expert id. null if tsukibito does it itself, which it only does in a project */
  expert: string | null;
  /** Given by tsukibito. Requests the user started directly have none */
  title?: string;
  /** Set when tsukibito made the request */
  askedBy?: RequestOrigin;
  /** The conversation of tsukibito that gets the result */
  reportTo?: string;
  /** Whether that conversation knows that the expert ended without a result */
  told?: boolean;
  /** Set if tsukibito goes on after the result. Results with the same value go to it together */
  followUp?: string;
  /** When it was made (ISO 8601), if that was before its conversation began */
  askedAt?: string;
  /** Set if it started by itself. The id of the trigger */
  trigger?: string;
  /** Set if the review agent began by itself */
  automatic?: boolean;
  /** Names the folder with its copies of repositories, if the expert has any */
  workspace?: string;
  /** Why it ended early */
  problem?: Problem;
  /** Whether it ended without the user having seen it */
  unread?: boolean;
  done: boolean;
  /** One line */
  conclusion?: string;
};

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
