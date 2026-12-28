import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import {
  applyChatEvent,
  type ChatEvent,
  type ChatState,
  type Decision,
  type Message,
  type Question,
} from "../shared/chat.ts";
import type { Effort } from "../shared/effort.ts";
import { targetOf } from "../shared/permissions.ts";
import type { Attachment } from "./attachments.ts";
import type { Session } from "./engine.ts";
import type { Judge, Judgement } from "./judge.ts";
import type { PassedSteps } from "./passedSteps.ts";
import { applyRules, type Access, type Action, type Verdict } from "./permissions.ts";
import type { PermissionStore } from "./permissionStore.ts";
import type { SecretGuard } from "./secretGuard.ts";

/** What the model hears of a question that ends without an answer */
const CLOSED = "The app was closed before the user answered.";
/** How long an agent has to stop when its conversation closes. One that hangs never does. */
const STOP_LIMIT_MS = 5000;
const STOPPED = "The work was stopped.";
/** Stands before the scope of what the user has refused in a conversation. It is saved. */
const REFUSED = "refused:";

type Listener = (event: ChatEvent) => void;

type Options = {
  access: Access;
  permissions: PermissionStore;
  secrets: SecretGuard;
  passed: PassedSteps;
  judge: Judge;
  /** What it was opened with, to compare it with what would be used now */
  basis: unknown;
  /** Puts back what the app has left out of a message to the model */
  complete: (message: Message) => Message;
  /** Called with every change, before the views are told */
  onEvent: (event: ChatEvent, chat: Chat) => void;
};

type SendOptions = {
  /** One that the model offers. The default of the model if not given */
  effort?: Effort | null;
  attachments?: Attachment[];
  /** Set when the message is not from the user, because the work started by itself */
  automatic?: boolean;
};

/** One conversation. Wraps the session of an engine and tells every open view what changes. */
export class Chat {
  readonly #session: Session;
  readonly #listeners = new Set<Listener>();
  readonly #options: Options;
  /** Sites for commands that the user has allowed once, which is until the conversation closes */
  readonly #allowedOnce = new Set<string>();
  /** Tools that only read and that the judge has let pass, until the conversation closes */
  readonly #judged = new Map<string, Judgement>();
  readonly #waiting = new Map<string, PromiseWithResolvers<Decision>>();
  readonly #closed = Promise.withResolvers<void>();
  #state: ChatState;
  #automatic = false;
  #closing = false;
  /** Set from the moment that a reply is stopped until the next message */
  #stopping: Promise<void> | undefined;
  /** Breaks off what the judge is deciding when the reply is stopped */
  #judging = new AbortController();
  #lastUsedAt = Date.now();

  constructor(session: Session, options: Options) {
    this.#session = session;
    const { complete } = options;
    this.#state = {
      ...session.state,
      messages: session.state.messages.map(complete),
      kept: options.secrets.list(session.id).length,
      passed: options.passed.count(session.id),
    };
    this.#options = options;
    session.on((event) =>
      this.#publish(event.type === "message" ? { ...event, message: complete(event.message) } : event),
    );
  }

  get id(): string {
    return this.#session.id;
  }

  get state(): ChatState {
    return this.#state;
  }

  /** Whether the last message was not from the user, because the work started by itself */
  get automatic(): boolean {
    return this.#automatic;
  }

  /** Resolves when the conversation is closed and no more changes will come. */
  get closed(): Promise<void> {
    return this.#closed.promise;
  }

  /** See `Options` */
  get basis(): unknown {
    return this.#options.basis;
  }

  /** Whether a view is open */
  get watched(): boolean {
    return this.#listeners.size > 0;
  }

  /** Now, if a view is open or a reply is in progress. */
  get lastUsedAt(): number {
    return this.watched || this.#state.running ? Date.now() : this.#lastUsedAt;
  }

  /** Passes the current state once and every change after it. Call the result to stop. */
  subscribe(listener: Listener): () => void {
    listener({ type: "snapshot", state: this.#state });
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
      this.#lastUsedAt = Date.now();
    };
  }

  async send(text: string, model: string, options: SendOptions = {}): Promise<void> {
    const { effort = null, attachments = [], automatic = false } = options;
    this.#automatic = automatic;
    this.#stopping = undefined;
    this.#judging = new AbortController();
    this.#publish({ type: "started" });
    try {
      if (model !== this.#state.model || effort !== this.#state.effort) {
        await this.#session.switchTo(model, effort);
      }
      await this.#session.send(text, attachments);
    } catch (error) {
      this.#publish({ type: "failed", error: (error as Error).message });
      this.#publish({ type: "finished" });
      throw error;
    }
  }

  /** Shows the messages that wait for their turn, and when a usage limit lets the reply go on. */
  showQueue(messages: Message[], resumesAt: string | null): void {
    const { queue, resumesAt: shown } = this.#state;
    if (resumesAt === shown && isDeepStrictEqual(messages, queue)) return;
    this.#publish({ type: "queue", messages, resumesAt });
  }

  /** Called when a secret was kept from the model, or from others. */
  showKept(): void {
    this.#publish({ type: "kept", count: this.#options.secrets.list(this.id).length });
  }

  /**
   * Called before the agent uses a tool. Waits for the user's answer if one is needed, or until the
   * agent waits no longer.
   */
  async review(action: Action, givenUp?: AbortSignal): Promise<Verdict> {
    const verdict = await this.#check(action, givenUp);
    if (!this.#stopping) return verdict;
    // Until the agent has stopped, it would go on with whatever it hears, also with a refusal.
    await this.#stopping.catch(() => {});
    return verdict.allowed ? { allowed: false, reason: STOPPED } : verdict;
  }

  async #check(action: Action, givenUp?: AbortSignal): Promise<Verdict> {
    const ruling = applyRules(action, this.#options.access);
    if (ruling.kind === "deny") return { allowed: false, reason: ruling.reason };
    try {
      await this.#options.secrets.checkAction(this.id, action, this.#options.access.directory);
      const allowed = ruling.kind === "allow" || (await this.confirm(ruling.question, givenUp));
      return allowed ? { allowed } : { allowed, reason: "The user declined." };
    } catch (error) {
      return { allowed: false, reason: (error as Error).message };
    }
  }

  /**
   * Returns whether the user agrees. Asks them, unless they have allowed it before or the judge finds
   * that they want it. Throws if that ends before there is an answer.
   */
  async confirm(question: Question, givenUp?: AbortSignal): Promise<boolean> {
    const { permissions, secrets } = this.#options;
    await secrets.checkQuestion(this.id, question);
    if (this.#mayGoOn(question, givenUp)) return true;
    const judgement = await this.#judge(question, givenUp);
    if (judgement?.allowed || this.#mayGoOn(question, givenUp)) return true;

    const id = randomUUID();
    const answer = Promise.withResolvers<Decision>();
    this.#waiting.set(id, answer);
    this.#publish({ type: "asked", approval: { id, ...question, doubt: judgement?.reason } });
    givenUp?.addEventListener("abort", () => this.#withdraw(id, givenUp.reason), { once: true });
    const decision = await answer.promise;
    const scope = scopeOf(question);
    const target = targetOf(question);
    if (scope && decision === "session") permissions.add(this.id, scope);
    if (scope && decision === "deny" && !this.#stopping) permissions.add(this.id, REFUSED + scope);
    // A command can connect to a site many times.
    if (scope && decision === "once" && question.kind === "network") this.#allowedOnce.add(scope);
    if (target && decision === "always") {
      permissions.allow(target);
      permissions.use(target);
    }
    for (const { id, ...other } of this.#state.approvals) {
      if (this.#isAllowed(other)) this.answer(id, "once");
    }
    return decision !== "deny";
  }

  /** Whether the user has allowed it before. Throws if the reply doesn't go on. */
  #mayGoOn(question: Question, givenUp?: AbortSignal): boolean {
    if (this.#closing) throw new Error(CLOSED);
    if (this.#stopping) throw new Error(STOPPED);
    givenUp?.throwIfAborted();
    return this.#isAllowed(question);
  }

  /** Has the judge decide if the user wants that, and notes what it lets pass. */
  async #judge(question: Question, givenUp?: AbortSignal): Promise<Judgement | null> {
    const { judge, passed, permissions } = this.#options;
    const scope = scopeOf(question);
    // The model could try again, and find a judge that has another opinion than the user.
    if (!judge.active || !scope || permissions.has(this.id, REFUSED + scope)) return null;
    const before = this.#judged.get(scope);
    if (before) return before;
    const asking = { id: this.id, model: this.#state.model! };
    const signals = [this.#judging.signal, ...(givenUp ? [givenUp] : [])];
    const judgement = await judge.decide(question, asking, AbortSignal.any(signals));
    // The user may have stopped the reply or allowed it for good in the meantime.
    if (!judgement?.allowed || this.#mayGoOn(question, givenUp)) return judgement;
    // An address can carry something out each time. The servers of the tools are the user's own.
    if (question.kind === "tool" && question.readOnly) this.#judged.set(scope, judgement);
    passed.add({ chatId: this.id, step: judgement.step, reason: judgement.reason });
    this.#publish({ type: "passed", count: passed.count(this.id) });
    return judgement;
  }

  /** Whether the user has agreed to more than one such question. Counts as a use. */
  #isAllowed(question: Question): boolean {
    const { permissions } = this.#options;
    const scope = scopeOf(question);
    if (scope && (permissions.has(this.id, scope) || this.#allowedOnce.has(scope))) return true;
    const target = targetOf(question);
    return target !== null && permissions.use(target);
  }

  /** Passes on the user's answer. Returns false if nothing is waiting for it. */
  answer(id: string, decision: Decision): boolean {
    const answer = this.#waiting.get(id);
    if (!answer) return false;
    this.#waiting.delete(id);
    this.#publish({ type: "answered", id });
    answer.resolve(decision);
    return true;
  }

  /** Takes back a question whose answer would have no effect any more. */
  #withdraw(id: string, reason: Error): void {
    const answer = this.#waiting.get(id);
    if (!answer) return;
    this.#waiting.delete(id);
    this.#publish({ type: "answered", id });
    answer.reject(reason);
  }

  async stop(): Promise<void> {
    this.#stopping = this.#session.stop();
    this.#judging.abort();
    for (const id of this.#waiting.keys()) this.answer(id, "deny");
    await this.#stopping;
  }

  async close(): Promise<void> {
    this.#closing = true;
    // The model stops first, or it would go on without the answers and ask for something else.
    this.#stopping = this.#session.stop();
    this.#judging.abort();
    // Not the same as a refusal: if the work goes on after a restart, the question comes again.
    for (const answer of this.#waiting.values()) answer.reject(new Error(CLOSED));
    this.#waiting.clear();
    await Promise.race([this.#stopping, sleep(STOP_LIMIT_MS, undefined, { ref: false })]);
    await this.#session.close();
    // The session can't report the end any more, so tell those who wait for the reply.
    if (this.#state.running) this.#publish({ type: "finished" });
    this.#closed.resolve();
  }

  #publish(event: ChatEvent): void {
    this.#state = applyChatEvent(this.#state, event);
    this.#lastUsedAt = Date.now();
    this.#options.onEvent(event, this);
    for (const listener of this.#listeners) listener(event);
  }
}

/**
 * Questions with the same scope are not asked again after "allow in this conversation". Scopes are
 * saved, so whoever changes one has to change the saved ones, too.
 */
function scopeOf(question: Question): string | null {
  switch (question.kind) {
    case "page":
      return `page:${question.site}`;
    case "tool":
      return `tool:${question.server}/${question.tool}`;
    case "write":
      return "write";
    case "network":
      return `network:${question.site}`;
    case "expert":
    case "trigger":
    case "comments":
    case "repository":
    case "command":
    case "standard":
    case "change":
      return null;
  }
}
