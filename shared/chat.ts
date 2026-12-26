// サーバーと画面の両方が使う、会話の状態とその更新方法。

export type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** 添付したファイルの名前 */
  files?: string[];
};

/** 画面からサーバーへ送る、添付ファイルの中身 */
export type UploadedFile = {
  name: string;
  /** base64 */
  data: string;
};

/** エージェントが、実行してよいかを利用者に尋ねていること */
export type Approval = { id: string } & (
  | {
      kind: "page";
      url: string;
      /** そのページのサイト。例: example.com */
      site: string;
    }
  | {
      kind: "tool";
      /** MCPサーバーの名前 */
      server: string;
      tool: string;
      /** ツールに渡す値をJSONで書いたもの */
      input: string;
    }
);

/** 今回だけ許可、この会話では同じサイトやツールを許可、断る */
export type Decision = "once" | "session" | "deny";

export type ChatState = {
  messages: Message[];
  /** 今選ばれているモデル */
  model: string | null;
  /** 返答の途中かどうか */
  running: boolean;
  /** 返事を待っている承認 */
  approvals: Approval[];
  /** 実行中のツールの説明 */
  activity: string | null;
  /** つながらないMCPサーバーの名前と理由 */
  brokenServers: Record<string, string>;
  /** 直前の依頼が失敗したときの理由 */
  error: string | null;
};

export type ChatEvent =
  | { type: "snapshot"; state: ChatState }
  | { type: "model"; model: string }
  | { type: "started" }
  | { type: "delta"; id: string; text: string }
  | { type: "message"; message: Message }
  | { type: "asked"; approval: Approval }
  | { type: "answered"; id: string }
  | { type: "activity"; label: string | null }
  | { type: "server"; name: string; problem: string | null }
  | { type: "failed"; error: string }
  | { type: "finished" };

/** 履歴の1行分 */
export type ChatSummary = {
  id: string;
  title: string;
  /** ISO 8601形式の日時 */
  updatedAt: string;
  /** 検索で見つかった部分の抜粋 */
  excerpt?: string;
};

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

export const emptyChat: ChatState = {
  messages: [],
  model: null,
  running: false,
  approvals: [],
  activity: null,
  brokenServers: {},
  error: null,
};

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
    case "asked":
      return { ...state, approvals: [...state.approvals, event.approval] };
    case "answered":
      return { ...state, approvals: state.approvals.filter(({ id }) => id !== event.id) };
    case "activity":
      return { ...state, activity: event.label };
    case "server": {
      const { [event.name]: _, ...others } = state.brokenServers;
      const brokenServers = event.problem ? { ...others, [event.name]: event.problem } : others;
      return { ...state, brokenServers };
    }
    case "failed":
      return { ...state, error: event.error };
    case "finished":
      return { ...state, running: false, activity: null };
  }
}

/** 同じidのメッセージがあれば置き換え、なければ末尾に足す。 */
function withMessage(state: ChatState, message: Message): ChatState {
  const index = state.messages.findLastIndex((m) => m.id === message.id);
  const messages =
    index === -1 ? [...state.messages, message] : state.messages.with(index, message);
  return { ...state, messages };
}
