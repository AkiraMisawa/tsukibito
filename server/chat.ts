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
  type UploadedFile,
} from "../shared/chat.ts";
import { toAttachment } from "./attachments.ts";
import { restoreChat, toChatEvent } from "./events.ts";

type Listener = (event: ChatEvent) => void;

/** 1つの会話。SDKのセッションを持ち、今の状態を見ている画面すべてに変化を伝える。 */
export class Chat {
  readonly #session: CopilotSession;
  readonly #listeners = new Set<Listener>();
  readonly #waiting = new Map<string, (decision: Decision) => void>();
  #state: ChatState;

  private constructor(session: CopilotSession, state: ChatState) {
    this.#session = session;
    this.#state = state;
    session.on((event) => {
      const chatEvent = toChatEvent(event);
      if (chatEvent) this.#publish(chatEvent);
    });
  }

  static async open(session: CopilotSession): Promise<Chat> {
    return new Chat(session, restoreChat(await session.getEvents()));
  }

  get id(): string {
    return this.#session.sessionId;
  }

  /** 今の状態を最初に1回渡し、その後は変化を渡す。返り値を呼ぶと止まる。 */
  subscribe(listener: Listener): () => void {
    listener({ type: "snapshot", state: this.#state });
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  async send(text: string, model: string, files: UploadedFile[] = []): Promise<void> {
    const attachments = files.map(toAttachment);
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

  /** エージェントがツールを使う前に呼ばれる。利用者が答えるまで待つ。 */
  async ask(request: PermissionRequest): Promise<PermissionRequestResult> {
    // 尋ね方を決めていない種類は、画面に出さずに断る。
    if (request.kind !== "url") return { kind: "reject" };

    const { url } = request;
    const site = URL.parse(url)?.hostname;
    if (!site) return { kind: "reject", feedback: "URLの形式が正しくありません" };

    const id = randomUUID();
    const decision = await new Promise<Decision>((resolve) => {
      this.#waiting.set(id, resolve);
      this.#publish({ type: "asked", approval: { id, url, site } });
    });
    switch (decision) {
      case "once":
        return { kind: "approve-once" };
      case "session":
        return { kind: "approve-for-session", domain: site };
      case "deny":
        return { kind: "reject", feedback: "利用者がこのページを開くことを断りました" };
    }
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
  }

  #publish(event: ChatEvent): void {
    this.#state = applyChatEvent(this.#state, event);
    for (const listener of this.#listeners) listener(event);
  }
}
