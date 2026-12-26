// サーバーと画面の両方が使う、会話の状態とその更新方法。

export type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
};

export type ChatState = {
  messages: Message[];
  /** 今選ばれているモデル */
  model: string | null;
  /** 返答の途中かどうか */
  running: boolean;
  /** 直前の依頼が失敗したときの理由 */
  error: string | null;
};

export type ChatEvent =
  | { type: "snapshot"; state: ChatState }
  | { type: "model"; model: string }
  | { type: "started" }
  | { type: "delta"; id: string; text: string }
  | { type: "message"; message: Message }
  | { type: "failed"; error: string }
  | { type: "finished" };

export type ModelOption = {
  /** SDKに渡すモデルのid。Azure OpenAIのものは azure/ で始まる */
  id: string;
  name: string;
  provider: "azure" | "copilot";
};

export type Models = {
  /** 使えるモデル。先頭が、新しい会話で最初に選ばれる */
  options: ModelOption[];
  /** GitHub Copilotを使うアカウント。ログインしていなければnull */
  copilotAccount: string | null;
  /** ログイン済みなのにGitHub Copilotのモデルを取得できなかったときの理由 */
  copilotProblem: string | null;
};

export const emptyChat: ChatState = { messages: [], model: null, running: false, error: null };

export function applyChatEvent(state: ChatState, event: ChatEvent): ChatState {
  switch (event.type) {
    case "snapshot":
      return event.state;
    case "model":
      return { ...state, model: event.model };
    case "started":
      return { ...state, running: true, error: null };
    case "delta": {
      const written = state.messages.findLast((m) => m.id === event.id)?.text ?? "";
      return withMessage(state, { id: event.id, role: "assistant", text: written + event.text });
    }
    case "message":
      return withMessage(state, event.message);
    case "failed":
      return { ...state, error: event.error };
    case "finished":
      return { ...state, running: false };
  }
}

/** 同じidのメッセージがあれば置き換え、なければ末尾に足す。 */
function withMessage(state: ChatState, message: Message): ChatState {
  const index = state.messages.findLastIndex((m) => m.id === message.id);
  const messages =
    index === -1 ? [...state.messages, message] : state.messages.with(index, message);
  return { ...state, messages };
}
