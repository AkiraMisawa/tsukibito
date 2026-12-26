import { randomUUID } from "node:crypto";
import type {
  CopilotSession,
  PermissionRequest,
  PermissionRequestResult,
} from "@github/copilot-sdk";
import {
  applyChatEvent,
  type ChatEvent,
  type ChatState,
  type Decision,
  type Question,
} from "../shared/chat.ts";
import type { Attachment } from "./attachments.ts";
import {
  eventTranslator,
  restoreChat,
  serverEvent,
  totalUsage,
  type EventTranslator,
} from "./events.ts";
import type { GraphStore } from "./graphStore.ts";
import { judge, type Access } from "./permissions.ts";

type Listener = (event: ChatEvent) => void;

/** One conversation. Wraps an SDK session and tells every open view what changes. */
export class Chat {
  readonly #session: CopilotSession;
  readonly #listeners = new Set<Listener>();
  readonly #access: Access;
  readonly #allowedScopes = new Set<string>();
  readonly #waiting = new Map<string, (decision: Decision) => void>();
  readonly #closed = Promise.withResolvers<void>();
  #state: ChatState;
  #lastUsedAt = Date.now();

  private constructor(
    session: CopilotSession,
    state: ChatState,
    access: Access,
    translate: EventTranslator,
  ) {
    this.#session = session;
    this.#state = state;
    this.#access = access;
    session.on((event) => {
      for (const chatEvent of translate(event)) this.#publish(chatEvent);
    });
  }

  static async open(session: CopilotSession, access: Access, graphs: GraphStore): Promise<Chat> {
    const translate = eventTranslator((id) => graphs.read(session.sessionId, id));
    const [events, { servers }, metrics] = await Promise.all([
      session.getEvents(),
      session.rpc.mcp.list(),
      session.rpc.usage.getMetrics(),
    ]);
    // The events about servers that failed to connect came before we listened, so ask again.
    const state = servers
      .map(({ name, status, error }) => serverEvent(name, status, error))
      .reduce(applyChatEvent, restoreChat(events, translate));
    return new Chat(session, { ...state, usage: totalUsage(metrics) }, access, translate);
  }

  get id(): string {
    return this.#session.sessionId;
  }

  get state(): ChatState {
    return this.#state;
  }

  /** Resolves when the conversation is closed and no more changes will come. */
  get closed(): Promise<void> {
    return this.#closed.promise;
  }

  /** Now, if a view is open or a reply is in progress. */
  get lastUsedAt(): number {
    return this.#listeners.size > 0 || this.#state.running ? Date.now() : this.#lastUsedAt;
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

  async send(text: string, model: string, attachments: Attachment[] = []): Promise<void> {
    this.#publish({ type: "started" });
    try {
      if (model !== this.#state.model) await this.#session.setModel(model);
      await this.#session.send({ prompt: text, attachments });
    } catch (error) {
      this.#publish({ type: "failed", error: (error as Error).message });
      this.#publish({ type: "finished" });
      throw error;
    }
  }

  /** Sends a message and waits until the reply is complete. */
  async run(text: string, model: string): Promise<void> {
    const finished = Promise.withResolvers<void>();
    const unsubscribe = this.subscribe(({ type }) => type === "finished" && finished.resolve());
    try {
      await this.send(text, model);
      await finished.promise;
    } finally {
      unsubscribe();
    }
  }

  /** Called before the agent uses a tool. Waits for the user's answer if one is needed. */
  async review(request: PermissionRequest): Promise<PermissionRequestResult> {
    const judgement = judge(request, this.#access);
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
      return null;
  }
}
