import { randomUUID } from "node:crypto";
import {
  applyChatEvent,
  type ChatEvent,
  type ChatState,
  type Decision,
  type Question,
} from "../shared/chat.ts";
import type { Effort } from "../shared/effort.ts";
import { canSwitch } from "../shared/models.ts";
import type { Attachment } from "./attachments.ts";
import type { Session } from "./engine.ts";
import { UserError } from "./errors.ts";
import { judge, type Access, type Action, type Verdict } from "./permissions.ts";

type Listener = (event: ChatEvent) => void;
type UsedEvent = Extract<ChatEvent, { type: "used" }>;

type Options = {
  access: Access;
  /** Called after each reply of the model */
  onUsed: (event: UsedEvent, chat: Chat) => void;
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
  readonly #allowedScopes = new Set<string>();
  readonly #waiting = new Map<string, (decision: Decision) => void>();
  readonly #closed = Promise.withResolvers<void>();
  #state: ChatState;
  #automatic = false;
  #lastUsedAt = Date.now();

  constructor(session: Session, options: Options) {
    this.#session = session;
    this.#state = session.state;
    this.#options = options;
    session.on((event) => this.#publish(event));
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

  /** What the expert may read besides its own folder */
  get folders(): string[] {
    return this.#options.access.folders;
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
    // Only conversations of Copilot can lack a model.
    if (!canSwitch(this.#state.model ?? "", model)) throw new UserError("engine-fixed");
    this.#automatic = automatic;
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

  /** Sends a message and waits until the reply is complete. */
  async run(text: string, model: string, options?: SendOptions): Promise<void> {
    const finished = Promise.withResolvers<void>();
    const unsubscribe = this.subscribe(({ type }) => type === "finished" && finished.resolve());
    try {
      await this.send(text, model, options);
      await finished.promise;
    } finally {
      unsubscribe();
    }
  }

  /** Called before the agent uses a tool. Waits for the user's answer if one is needed. */
  async review(action: Action): Promise<Verdict> {
    const judgement = judge(action, this.#options.access);
    if (judgement.kind === "deny") return { allowed: false, reason: judgement.reason };
    if (judgement.kind === "allow" || (await this.confirm(judgement.question))) {
      return { allowed: true };
    }
    return { allowed: false, reason: "The user declined." };
  }

  /** Asks the user and returns whether they agree. */
  async confirm(question: Question): Promise<boolean> {
    const scope = scopeOf(question);
    if (scope && this.#allowedScopes.has(scope)) return true;

    const id = randomUUID();
    const decision = await new Promise<Decision>((resolve) => {
      this.#waiting.set(id, resolve);
      this.#publish({ type: "asked", approval: { id, ...question } });
    });
    // A command can connect to a site many times.
    const forAll = decision === "session" || (decision === "once" && question.kind === "network");
    if (scope && forAll) this.#allowedScopes.add(scope);
    return decision !== "deny";
  }

  /** Passes on the user's answer. Returns false if nothing is waiting for it. */
  answer(id: string, decision: Decision): boolean {
    const resolve = this.#waiting.get(id);
    if (!resolve) return false;
    this.#waiting.delete(id);
    this.#publish({ type: "answered", id });
    resolve(decision);
    return true;
  }

  async stop(): Promise<void> {
    for (const id of this.#waiting.keys()) this.answer(id, "deny");
    await this.#session.stop();
  }

  async close(): Promise<void> {
    await this.stop();
    await this.#session.close();
    // The session can't report the end any more, so tell those who wait for the reply.
    if (this.#state.running) this.#publish({ type: "finished" });
    this.#closed.resolve();
  }

  #publish(event: ChatEvent): void {
    this.#state = applyChatEvent(this.#state, event);
    this.#lastUsedAt = Date.now();
    if (event.type === "used") this.#options.onUsed(event, this);
    for (const listener of this.#listeners) listener(event);
  }
}

/** Questions with the same scope are not asked again after "allow in this conversation". */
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
    case "repository":
    case "command":
    case "change":
      return null;
  }
}
