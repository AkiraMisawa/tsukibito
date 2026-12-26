import { randomUUID } from "node:crypto";
import type {
  CopilotSession,
  PermissionRequest,
  PermissionRequestResult,
} from "@github/copilot-sdk";
import {
  applyChatEvent,
  type Approval,
  type ChatEvent,
  type ChatState,
  type Decision,
} from "../shared/chat.ts";
import type { Attachment } from "./attachments.ts";
import { restoreChat, serverEvent, toChatEvents, totalUsage } from "./events.ts";
import { judge, type Access } from "./permissions.ts";

type Listener = (event: ChatEvent) => void;

/** 利用者に尋ねること。scopeが同じものは、「この会話では許可」のあと尋ねなくなる */
export type Question = Omit<Approval, "id">;

/** 1つの会話。SDKのセッションを持ち、今の状態を見ている画面すべてに変化を伝える。 */
export class Chat {
  readonly #session: CopilotSession;
  readonly #listeners = new Set<Listener>();
  readonly #access: Access;
  readonly #allowedScopes = new Set<string>();
  readonly #waiting = new Map<string, (decision: Decision) => void>();
  #state: ChatState;
  #lastUsedAt = Date.now();

  private constructor(session: CopilotSession, state: ChatState, access: Access) {
    this.#session = session;
    this.#state = state;
    this.#access = access;
    session.on((event) => {
      for (const chatEvent of toChatEvents(event)) this.#publish(chatEvent);
    });
  }

  static async open(session: CopilotSession, access: Access): Promise<Chat> {
    const [events, { servers }, metrics] = await Promise.all([
      session.getEvents(),
      session.rpc.mcp.list(),
      session.rpc.usage.getMetrics(),
    ]);
    // つながらなかったことを知らせるイベントは、ここに来る前に終わっているので読み直す。
    const state = servers
      .map(({ name, status, error }) => serverEvent(name, status, error))
      .reduce(applyChatEvent, restoreChat(events));
    return new Chat(session, { ...state, usage: totalUsage(metrics) }, access);
  }

  get id(): string {
    return this.#session.sessionId;
  }

  get state(): ChatState {
    return this.#state;
  }

  /** 最後に使われていた時刻。画面で開いているか、返答の途中なら今になる。 */
  get lastUsedAt(): number {
    return this.#listeners.size > 0 || this.#state.running ? Date.now() : this.#lastUsedAt;
  }

  /** 今の状態を最初に1回渡し、その後は変化を渡す。返り値を呼ぶと止まる。 */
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

  /** 送って、返答が終わるまで待つ。 */
  async run(text: string, model: string): Promise<void> {
    let finish = () => {};
    const finished = new Promise<void>((resolve) => (finish = resolve));
    const unsubscribe = this.subscribe((event) => event.type === "finished" && finish());
    try {
      await this.send(text, model);
      await finished;
    } finally {
      unsubscribe();
    }
  }

  /** エージェントがツールを使う前に呼ばれる。必要なら、利用者が答えるまで待つ。 */
  async review(request: PermissionRequest): Promise<PermissionRequestResult> {
    const judgement = judge(request, this.#access);
    if (judgement.kind === "deny") return { kind: "reject", feedback: judgement.reason };
    if (judgement.kind === "allow" || (await this.confirm(judgement.question))) {
      return { kind: "approve-once" };
    }
    return { kind: "reject", feedback: "利用者が断りました" };
  }

  /** 利用者に尋ね、許可されたかどうかを返す。 */
  async confirm(question: Question): Promise<boolean> {
    const { scope } = question;
    if (scope && this.#allowedScopes.has(scope)) return true;

    const id = randomUUID();
    const decision = await new Promise<Decision>((resolve) => {
      this.#waiting.set(id, resolve);
      this.#publish({ type: "asked", approval: { id, ...question } });
    });
    if (scope && decision === "session") this.#allowedScopes.add(scope);
    return decision !== "deny";
  }

  /** 承認への返事。もう待っていなければfalseを返す。 */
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
    // 切ったあとは終わりの知らせが届かないので、返答を待っている側に伝える。
    if (this.#state.running) this.#publish({ type: "finished" });
  }

  #publish(event: ChatEvent): void {
    this.#state = applyChatEvent(this.#state, event);
    this.#lastUsedAt = Date.now();
    for (const listener of this.#listeners) listener(event);
  }
}
