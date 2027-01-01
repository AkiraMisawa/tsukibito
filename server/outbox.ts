import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { RequestResult } from "../shared/chat.ts";
import type { Effort } from "../shared/effort.ts";
import type { AddedPart, Quote } from "../shared/inquiries.ts";
import type { Attachment } from "./attachments.ts";
import { writeJson } from "./files.ts";

/** A message to a conversation whose reply isn't complete */
export type Outgoing = {
  id: string;
  chatId: string;
  /** ISO 8601. Earlier messages go first */
  at: string;
  text: string;
  /** What it replies to */
  quote?: Quote;
  parts?: AddedPart[];
  /** Whether that is a question on a card, which the text answers */
  answers?: boolean;
  /** Whether the text is feedback on pull requests instead of what someone has said */
  feedback?: boolean;
  /** Whether it has no text, and has the work go on with what has changed in the app for it */
  goesOn?: boolean;
  attachments?: Attachment[];
  /** What came out of requests to experts. The model gets it before `text` */
  results?: RequestResult[];
  /** Whether it goes only with the next message */
  held?: boolean;
  /** Those of the conversation when omitted */
  model?: string;
  effort?: Effort | null;
  /** Set if the work started by itself. "shared" if all work of its kind shares what it may use per day */
  maxTokens?: number | "shared";
  /** Whether the user started such work, which then goes on while automatic work is stopped */
  byHand?: boolean;
  /** Whether the user waits for it. It then doesn't wait for other requests */
  direct?: boolean;
  /** How often it was sent. More than once if the app was closed during the reply */
  attempts: number;
  /** Whether the conversation has it */
  arrived?: boolean;
  /** Set while a usage limit or an outage holds it back (ISO 8601) */
  resumesAt?: string;
  /** Why the model couldn't be reached the last time. Not set if it was a usage limit */
  outage?: string;
  /** How often in a row the model hasn't answered for the same one of these reasons */
  refusals?: number;
};

/** Whether the work started by itself, so that it has a limit */
export function isAutomatic({ maxTokens }: Outgoing): boolean {
  return maxTokens !== undefined;
}

const EXTENSION = ".json";

/** Keeps messages until their reply is complete, in one file each, so that a restart loses none. */
export class Outbox {
  readonly #directory: string;
  /** Oldest first */
  readonly #messages: Map<string, Outgoing>;

  constructor(directory: string) {
    this.#directory = directory;
    mkdirSync(directory, { recursive: true });
    const names = readdirSync(directory).filter((name) => name.endsWith(EXTENSION));
    const saved = names.map((name) => JSON.parse(readFileSync(join(directory, name), "utf8")) as Outgoing);
    saved.sort((a, b) => Number(a.id) - Number(b.id));
    this.#messages = new Map(saved.map((message) => [message.id, message]));
  }

  get all(): Outgoing[] {
    return [...this.#messages.values()];
  }

  of(chatId: string): Outgoing[] {
    return this.all.filter((message) => message.chatId === chatId);
  }

  add(draft: Omit<Outgoing, "id" | "at" | "attempts">): Outgoing {
    const now = Date.now();
    const last = Number([...this.#messages.keys()].at(-1) ?? 0);
    const id = String(Math.max(now, last + 1));
    const message = { ...draft, id, at: new Date(now).toISOString(), attempts: 0 };
    this.save(message);
    return message;
  }

  save(message: Outgoing): void {
    this.#messages.set(message.id, message);
    writeJson(this.#path(message.id), message);
  }

  delete(id: string): void {
    if (this.#messages.delete(id)) rmSync(this.#path(id), { force: true });
  }

  #path(id: string): string {
    return join(this.#directory, `${id}${EXTENSION}`);
  }
}
