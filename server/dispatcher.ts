import type { ChatEvent, UsageLimit } from "../shared/chat.ts";
import type { Problem } from "../shared/problems.ts";
import { isIncoming, resume } from "./appMessages.ts";
import type { ShownFile } from "./attachments.ts";
import type { Chat } from "./chat.ts";
import { toProblem, UserError } from "./errors.ts";
import { isAutomatic, type Outbox, type Outgoing } from "./outbox.ts";

/** Gives up after this, in case the message itself brings the app down. */
const MAX_ATTEMPTS = 5;
const MINUTE_MS = 60_000;
/** How long it waits at most before it tries again, where nobody says when */
const LONGEST_WAIT_MS = 60 * MINUTE_MS;
/** How often in a row it tries again during an outage, which takes about five hours. It may be a mistake in the settings */
const MAX_TRIES_IN_OUTAGE = 10;

export type Ending = {
  /** Why there is no complete reply */
  problem?: Problem;
  /** Whether the user ended it */
  stopped: boolean;
};

type Hooks = {
  /** How many requests may be in progress at once */
  limit: () => number;
  /** Whether a conversation counts towards the limit */
  counts: (chatId: string) => boolean;
  /** Whether a message has to wait, however much room there is */
  paused: (message: Outgoing) => boolean;
  /** Whether a message goes on by itself once a usage limit or an outage is over */
  resumes: (message: Outgoing) => boolean;
  open: (message: Outgoing) => Promise<Chat>;
  /** Writes the text of a message at the last moment, and loads the files that go along with it. */
  compose: (message: Outgoing) => Promise<{ text: string; files: ShownFile[] }>;
  /** What waits for a conversation has changed. */
  onQueue: (chatId: string) => void;
  /** Called when a reply is complete, or can't be had. */
  onEnd: (message: Outgoing, ending: Ending) => void;
};

/** A message on its way to the model, or being answered */
type Active = {
  message: Outgoing;
  /** Resolves when the conversation has been given the message */
  delivery: Promise<void>;
  /** Resolves when the message is part of the conversation, or will never be */
  arrival: PromiseWithResolvers<void>;
  chat?: Chat;
  /** ISO 8601 */
  since: string;
  sent: boolean;
  stopped: boolean;
  problem?: Problem;
  /** Set if a usage limit has broken off the reply */
  limit?: UsageLimit;
  /** Why the model couldn't be reached, if that has broken off the reply */
  outage?: string;
  /** Whether the model has answered anything this time */
  answered?: boolean;
};

/** Whether it doesn't wait for the user */
const isMoving = ({ chat }: Active) => !chat?.state.approvals.length;

/**
 * Sends messages to conversations: one after another in each of them, and to no more experts at once
 * than the user allows. What was under way when the app was closed goes on at the next start.
 */
export class Dispatcher {
  readonly #outbox: Outbox;
  readonly #hooks: Hooks;
  /** By the id of the conversation */
  readonly #active = new Map<string, Active>();
  #stopped = false;
  /** Runs until the next message may go on that a usage limit or an outage holds back */
  #timer?: NodeJS.Timeout;

  constructor(outbox: Outbox, hooks: Hooks) {
    this.#outbox = outbox;
    this.#hooks = hooks;
  }

  /** What is in progress stays in the outbox. */
  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#timer);
    for (const { arrival } of this.#active.values()) arrival.resolve();
  }

  get busy(): boolean {
    return this.#active.size > 0;
  }

  /** Whether a message is on its way to a conversation, or being answered there */
  isActive(chatId: string): boolean {
    return this.#active.has(chatId);
  }

  /** Since when a message is being answered in a conversation (ISO 8601) */
  since(chatId: string): string | undefined {
    return this.#active.get(chatId)?.since;
  }

  /** Everything to a conversation that has no complete reply, oldest first */
  messages(chatId: string): Outgoing[] {
    return this.#outbox.of(chatId);
  }

  /** The message that is being answered in a conversation */
  current(chatId: string): Outgoing | undefined {
    return this.#active.get(chatId)?.message;
  }

  /** What still waits for its turn in a conversation */
  waiting(chatId: string): Outgoing[] {
    return this.messages(chatId).filter(({ id }) => id !== this.current(chatId)?.id);
  }

  /** Resolves when the message has arrived, or waits for its turn. */
  async add(draft: Parameters<Outbox["add"]>[0]): Promise<void> {
    // The user may have chosen another model, because the limit isn't one of that.
    if (draft.direct) this.#lift(draft.chatId, { model: draft.model, effort: draft.effort });
    const message = this.#outbox.add(draft);
    this.next();
    const active = this.#active.get(message.chatId);
    this.#hooks.onQueue(message.chatId);
    if (active?.message.id === message.id) await active.delivery;
  }

  /** What goes to a conversation with its next message */
  held(chatId: string): Outgoing | undefined {
    return this.messages(chatId).find(({ held }) => held);
  }

  get allHeld(): Outgoing[] {
    return this.#outbox.all.filter(({ held }) => held);
  }

  /** Changes what goes to a conversation with its next message. */
  hold(chatId: string, results: Outgoing["results"] = []): void {
    const held = this.held(chatId);
    if (held && results.length === 0) this.#outbox.delete(held.id);
    else if (held) this.#outbox.save({ ...held, results });
    else if (results.length > 0) this.#outbox.add({ chatId, text: "", results, held: true });
    this.#hooks.onQueue(chatId);
  }

  /** Sends what is held without waiting for another message. */
  release(chatId: string, limits: Pick<Outgoing, "maxTokens" | "byHand"> = {}): void {
    const held = this.held(chatId);
    if (held) this.#outbox.save({ ...held, ...limits, held: undefined });
    this.next();
  }

  /** Takes back what would go to a conversation by itself, or one message. Returns whether there was any. */
  cancel(chatId: string, id?: string): boolean {
    const waiting = this.waiting(chatId).filter((message) => (id ? message.id === id : !message.held));
    for (const message of waiting) this.#outbox.delete(message.id);
    if (waiting.length > 0) this.#hooks.onQueue(chatId);
    return waiting.length > 0;
  }

  /** When a conversation goes on that a usage limit or an outage holds back, and why the model couldn't be reached */
  pause(chatId: string): Pick<Outgoing, "resumesAt" | "outage"> {
    const { resumesAt, outage } = this.waiting(chatId).find(({ resumesAt }) => resumesAt) ?? {};
    return { resumesAt, outage };
  }

  /** Whether a reply is in progress that doesn't wait for the user, or goes on after the longest pause at the latest */
  get isAtWork(): boolean {
    const soon = Date.now() + LONGEST_WAIT_MS;
    return (
      [...this.#active.values()].some(isMoving) ||
      this.#outbox.all.some((message) => Date.parse(message.resumesAt ?? "") <= soon && !this.#hooks.paused(message))
    );
  }

  /** Doesn't wait any longer for the end of a usage limit or an outage. */
  retry(chatId: string): void {
    this.#lift(chatId);
    this.next();
    this.#hooks.onQueue(chatId);
  }

  #lift(chatId: string, change: Pick<Outgoing, "model" | "effort"> = {}): void {
    for (const message of this.waiting(chatId)) {
      if (message.resumesAt) this.#outbox.save({ ...message, ...change, resumesAt: undefined });
    }
  }

  /** Ends the reply in progress. What was asked stays in the conversation, so that it can go on. */
  async interrupt(chatId: string, problem?: Problem): Promise<void> {
    const active = this.#active.get(chatId);
    if (!active) return;
    active.stopped = !problem;
    active.problem = problem;
    await active.arrival.promise;
    if (active === this.#active.get(chatId)) await active.chat?.stop();
  }

  /** Breaks off the reply in progress. It goes on once the message isn't paused any more. */
  suspend(chatId: string): void {
    const active = this.#active.get(chatId);
    if (!active) return;
    this.#active.delete(chatId);
    active.arrival.resolve();
    // This says nothing against the message, however often it happens.
    this.#outbox.save({ ...active.message, attempts: Math.min(active.message.attempts, 1) });
    this.#hooks.onQueue(chatId);
    this.next();
  }

  /** Forgets a conversation that is being deleted. */
  forget(chatId: string): void {
    this.#active.get(chatId)?.arrival.resolve();
    this.#active.delete(chatId);
    for (const { id } of this.messages(chatId)) this.#outbox.delete(id);
    this.next();
  }

  /** Has to be told what happens in every conversation. */
  notice(chat: Chat, event: ChatEvent): void {
    const active = this.#active.get(chat.id);
    if (!active || this.#stopped) return;
    if (event.type === "message" && isIncoming(event.message)) {
      active.message = { ...active.message, arrived: true };
      this.#outbox.save(active.message);
      active.arrival.resolve();
      this.#hooks.onQueue(chat.id);
    }
    if (event.type === "used") active.answered = true;
    if (event.type === "failed") {
      active.limit = event.limit;
      active.outage = event.outage && event.error;
    }
    if (event.type === "finished" && active.sent) this.#end(active);
    // Who waits for the user makes room for another.
    if (event.type === "asked") this.next();
  }

  /** Sends whatever can go now. */
  next(): void {
    if (this.#stopped) return;
    // One time for all of it, or a message could come due in between and get no timer.
    const now = Date.now();
    const passed = new Set<string>();
    for (const message of this.#outbox.all) {
      const { chatId, direct, attempts, held, resumesAt } = message;
      if (held || passed.has(chatId) || this.#active.has(chatId)) continue;
      if (this.#hooks.paused(message)) continue;
      passed.add(chatId);
      if (resumesAt && Date.parse(resumesAt) > now) continue;
      const urgent = direct && attempts === 0;
      if (!urgent && this.#hooks.counts(chatId) && this.#working >= this.#hooks.limit()) continue;
      const active: Active = {
        message,
        delivery: Promise.resolve(),
        arrival: Promise.withResolvers(),
        since: new Date().toISOString(),
        sent: false,
        stopped: false,
      };
      this.#active.set(chatId, active);
      active.delivery = this.#deliver(active);
      // The user hears of it from `onEnd`, or from `add`.
      active.delivery.catch(() => {});
    }
    this.#setTimer(now);
  }

  #setTimer(now: number): void {
    clearTimeout(this.#timer);
    const waits = this.#outbox.all
      .map(({ resumesAt }) => (resumesAt ? Date.parse(resumesAt) - now : 0))
      .filter((wait) => wait > 0);
    if (waits.length === 0) return;
    // A timer stands still while the computer sleeps, so look at the clock now and then.
    this.#timer = setTimeout(() => this.next(), Math.min(...waits, MINUTE_MS)).unref();
  }

  get #working(): number {
    return [...this.#active].filter(([chatId, active]) => this.#hooks.counts(chatId) && isMoving(active)).length;
  }

  async #deliver(active: Active): Promise<void> {
    const { chatId, attempts, model, effort, arrived, refusals = 0 } = active.message;
    try {
      if (attempts >= MAX_ATTEMPTS) throw new UserError("interrupted");
      const chat = await this.#hooks.open(active.message);
      active.chat = chat;
      if (this.#stopped || active !== this.#active.get(chatId)) return;
      active.message = { ...active.message, attempts: attempts + 1, resumesAt: undefined };
      if (!arrived) this.#addHeld(active.message);
      this.#outbox.save(active.message);
      const composed = await this.#hooks.compose(active.message);
      if (this.#stopped || active !== this.#active.get(chatId)) return;
      const text = arrived ? resume(composed.text, refusals > 1) : composed.text;
      await chat.send(text, model ?? chat.state.model!, {
        effort: effort === undefined ? chat.state.effort : effort,
        files: arrived ? [] : composed.files,
        automatic: isAutomatic(active.message),
      });
      active.sent = true;
      // The reply can be complete before we know that the message has arrived.
      if (!chat.state.running) this.#end(active);
    } catch (error) {
      if (active !== this.#active.get(chatId)) return;
      const { results } = active.message;
      if (results && !active.message.arrived) this.hold(chatId, [...results, ...(this.held(chatId)?.results ?? [])]);
      active.problem = toProblem(error);
      this.#end(active);
      throw error;
    }
  }

  #addHeld(message: Outgoing): void {
    const held = this.held(message.chatId);
    if (!held) return;
    message.results = [...(message.results ?? []), ...held.results!];
    this.#outbox.delete(held.id);
  }

  #end(active: Active): void {
    const { message, chat, stopped, sent } = active;
    // The app may be closing, or the conversation may be gone.
    if (this.#stopped || this.#active.get(message.chatId) !== active) return;
    this.#active.delete(message.chatId);
    const canWait = !stopped && !active.problem && this.#hooks.resumes(message);
    if (canWait && (active.limit || active.outage !== undefined) && this.#postpone(active)) return;
    this.#outbox.delete(message.id);
    active.arrival.resolve();
    const error = sent ? chat!.state.error : null;
    const problem = active.problem ?? (error ? { code: "unexpected" as const, detail: error } : undefined);
    this.#hooks.onEnd(message, { problem, stopped });
    this.#hooks.onQueue(message.chatId);
    this.next();
  }

  /** Has the reply go on once the usage limit or the outage is over. Returns false if that has lasted too long. */
  #postpone({ message, answered, arrival, limit, outage }: Active): boolean {
    const isSameReason = (message.outage === undefined) === (outage === undefined);
    const refusals = answered || !isSameReason ? 1 : (message.refusals ?? 0) + 1;
    if (outage !== undefined && refusals > MAX_TRIES_IN_OUTAGE) return false;
    const { until = "" } = limit ?? {};
    const wait = Math.min(LONGEST_WAIT_MS, MINUTE_MS * 2 ** (refusals - 1));
    const time = Date.parse(until) > Date.now() ? Date.parse(until) : Date.now() + wait;
    // A refusal says nothing against the message.
    this.#outbox.save({ ...message, attempts: 1, refusals, outage, resumesAt: new Date(time).toISOString() });
    arrival.resolve();
    this.#hooks.onQueue(message.chatId);
    this.next();
    return true;
  }
}
