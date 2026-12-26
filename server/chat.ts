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
  type UploadedFile,
} from "../shared/chat.ts";
import { toAttachment } from "./attachments.ts";
import { restoreChat, serverEvent, toChatEvent } from "./events.ts";

type Listener = (event: ChatEvent) => void;

/** 利用者への尋ね方と、「この会話では許可」のときにSDKへ覚えさせる範囲 */
type Question = {
  ask: (id: string) => Approval;
  allowForSession: PermissionRequestResult;
};

/** 1つの会話。SDKのセッションを持ち、今の状態を見ている画面すべてに変化を伝える。 */
export class Chat {
  readonly #session: CopilotSession;
  readonly #listeners = new Set<Listener>();
  readonly #waiting = new Map<string, (decision: Decision) => void>();
  #state: ChatState;
  #lastUsedAt = Date.now();

  private constructor(session: CopilotSession, state: ChatState) {
    this.#session = session;
    this.#state = state;
    session.on((event) => {
      const chatEvent = toChatEvent(event);
      if (chatEvent) this.#publish(chatEvent);
    });
  }

  static async open(session: CopilotSession): Promise<Chat> {
    const [events, { servers }] = await Promise.all([session.getEvents(), session.rpc.mcp.list()]);
    // つながらなかったことを知らせるイベントは、ここに来る前に終わっているので読み直す。
    const state = servers
      .map(({ name, status, error }) => serverEvent(name, status, error))
      .reduce(applyChatEvent, restoreChat(events));
    return new Chat(session, state);
  }

  get id(): string {
    return this.#session.sessionId;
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
    const question = toQuestion(request);
    // 尋ね方を決めていない種類は、画面に出さずに断る。
    if (!question) return { kind: "reject" };

    const id = randomUUID();
    const decision = await new Promise<Decision>((resolve) => {
      this.#waiting.set(id, resolve);
      this.#publish({ type: "asked", approval: question.ask(id) });
    });
    switch (decision) {
      case "once":
        return { kind: "approve-once" };
      case "session":
        return question.allowForSession;
      case "deny":
        return { kind: "reject", feedback: "利用者が断りました" };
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
    this.#lastUsedAt = Date.now();
    for (const listener of this.#listeners) listener(event);
  }
}

function toQuestion(request: PermissionRequest): Question | null {
  if (request.kind === "url") {
    const { url } = request;
    const site = URL.parse(url)?.hostname;
    if (!site) return null;
    return {
      ask: (id) => ({ id, kind: "page", url, site }),
      allowForSession: { kind: "approve-for-session", domain: site },
    };
  }
  if (request.kind === "mcp") {
    const { serverName, toolName, args } = request;
    const input = JSON.stringify(args ?? {}, null, 2);
    // toolNameは「サーバー名-ツール名」の形で届く。
    const tool = toolName.startsWith(`${serverName}-`)
      ? toolName.slice(serverName.length + 1)
      : toolName;
    return {
      ask: (id) => ({ id, kind: "tool", server: serverName, tool, input }),
      allowForSession: {
        kind: "approve-for-session",
        approval: { kind: "mcp", serverName, toolName: tool },
      },
    };
  }
  return null;
}
