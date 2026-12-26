import type { CopilotSession } from "@github/copilot-sdk";
import { applyChatEvent, type ChatEvent, type ChatState } from "../shared/chat.ts";
import { restoreChat, toChatEvent } from "./events.ts";

type Listener = (event: ChatEvent) => void;

/** 1つの会話。SDKのセッションを持ち、今の状態を見ている画面すべてに変化を伝える。 */
export class Chat {
  readonly #session: CopilotSession;
  readonly #listeners = new Set<Listener>();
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

  async send(text: string, model: string): Promise<void> {
    this.#publish({ type: "started" });
    try {
      if (model !== this.#state.model) await this.#session.setModel(model);
      await this.#session.send({ prompt: text });
    } catch (error) {
      this.#publish({ type: "failed", error: (error as Error).message });
      this.#publish({ type: "finished" });
      throw error;
    }
  }

  async stop(): Promise<void> {
    await this.#session.abort();
  }

  #publish(event: ChatEvent): void {
    this.#state = applyChatEvent(this.#state, event);
    for (const listener of this.#listeners) listener(event);
  }
}
