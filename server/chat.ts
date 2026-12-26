import { randomUUID } from "node:crypto";
import type {
  CopilotSession,
  PermissionRequest,
  PermissionRequestResult,
} from "@github/copilot-sdk";
import {
  addUsage,
  applyChatEvent,
  type ChatEvent,
  type ChatState,
  type Decision,
  type Question,
  type Usage,
} from "../shared/chat.ts";
import type { Effort } from "../shared/effort.ts";
import type { Attachment } from "./attachments.ts";
import {
  eventTranslator,
  restoreChat,
  serverEvent,
  totalUsage,
  type EventTranslator,
} from "./events.ts";
import type { GraphData } from "./graphStore.ts";
import { judge, type Access } from "./permissions.ts";

type Listener = (event: ChatEvent) => void;

type Options = {
  access: Access;
  /** Returns the data that draw_graph saved */
  readGraph: (id: string) => GraphData | null;
  /** Throws the reason if the model can't be used */
  checkModel: (model: string) => Promise<void>;
  /** Called after each reply of the model */
  onUsed: (usage: Usage, chat: Chat) => void;
};

type SendOptions = {
  /** One that the model offers. The default of the model if not given */
  effort?: Effort | null;
  attachments?: Attachment[];
  /** Set when the message is not from the user, because the work started by itself */
  automatic?: boolean;
};

/** One conversation. Wraps an SDK session and tells every open view what changes. */
export class Chat {
  readonly #session: CopilotSession;
  readonly #listeners = new Set<Listener>();
  readonly #options: Options;
  readonly #allowedScopes = new Set<string>();
  readonly #waiting = new Map<string, (decision: Decision) => void>();
  readonly #closed = Promise.withResolvers<void>();
  #state: ChatState;
  #automatic = false;
  #lastUsedAt = Date.now();

  private constructor(
    session: CopilotSession,
    state: ChatState,
    options: Options,
    translate: EventTranslator,
  ) {
    this.#session = session;
    this.#state = state;
    this.#options = options;
    session.on((event) => {
      for (const chatEvent of translate(event)) this.#publish(chatEvent);
    });
  }

  static async open(session: CopilotSession, options: Options): Promise<Chat> {
    const translate = eventTranslator(options.readGraph);
    const [events, { servers }, metrics] = await Promise.all([
      session.getEvents(),
      session.rpc.mcp.list(),
      session.rpc.usage.getMetrics(),
    ]);
    // The events about servers that failed to connect came before we listened, so ask again.
    const state = servers
      .map(({ name, status, error }) => serverEvent(name, status, error))
      .reduce(applyChatEvent, restoreChat(events, translate));
    // The saved events have only the usage of summaries, which the totals lack.
    const usage = addUsage(totalUsage(metrics), state.usage);
    return new Chat(session, { ...state, usage }, options, translate);
  }

  get id(): string {
    return this.#session.sessionId;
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
    this.#publish({ type: "started" });
    try {
      await this.#options.checkModel(model);
      if (model !== this.#state.model || effort !== this.#state.effort) {
        // Without an effort the SDK would keep the last one, also for models that refuse it.
        await this.#session.rpc.model.switchTo({ modelId: model, reasoningEffort: effort });
      }
      await this.#session.send({ prompt: text, attachments });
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
  async review(request: PermissionRequest): Promise<PermissionRequestResult> {
    const judgement = judge(request, this.#options.access);
    if (judgement.kind === "deny") return { kind: "reject", feedback: judgement.reason };
    if (judgement.kind === "allow" || (await this.confirm(judgement.question))) {
      return { kind: "approve-once" };
    }
    return { kind: "reject", feedback: "The user declined." };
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
    if (scope && decision === "session") this.#allowedScopes.add(scope);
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
    await this.#session.abort();
  }

  async close(): Promise<void> {
    await this.stop();
    await this.#session.disconnect();
    // The session can't report the end any more, so tell those who wait for the reply.
    if (this.#state.running) this.#publish({ type: "finished" });
    this.#closed.resolve();
  }

  #publish(event: ChatEvent): void {
    this.#state = applyChatEvent(this.#state, event);
    this.#lastUsedAt = Date.now();
    if (event.type === "used") this.#options.onUsed(event.usage, this);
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
    case "expert":
    case "trigger":
      return null;
  }
}
