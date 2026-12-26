// サーバーと画面の両方が使う、会話の状態とその更新方法。

export type Message = {
  id: string;
  /** requestは、tsukibitoが専門家に仕事を頼んだことを表す。textは依頼の題名になる */
  role: "user" | "assistant" | "request";
  text: string;
  /** 添付したファイルの名前 */
  files?: string[];
  /** 前の依頼の続きを頼んだときの、その依頼のid */
  requestId?: string;
};

/** 画面からサーバーへ送る、添付ファイルの中身 */
export type UploadedFile = {
  name: string;
  /** base64 */
  data: string;
};

/** エージェントが、実行してよいかを利用者に尋ねていること */
export type Approval = {
  id: string;
  /** 尋ねる文 */
  text: string;
  /** 開くURL、ツールに渡す値、書き込む内容など */
  content: string;
  /** 「この会話では許可」にできる範囲。例: example.com。なければ1回ずつしか許可できない */
  scope?: string;
};

/** 今回だけ許可、この会話では同じ範囲を許可、断る */
export type Decision = "once" | "session" | "deny";

/** モデルとのやり取りの量 */
export type Usage = {
  /** 送ったトークン。前と同じ部分も毎回数える */
  input: number;
  /** inputのうち、前と同じなので安く済んだ分 */
  cached: number;
  output: number;
  /** 使ったGitHub CopilotのAIクレジット。Azure OpenAIでは0 */
  credits: number;
};

export type ChatState = {
  messages: Message[];
  usage: Usage;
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
  | { type: "used"; usage: Usage }
  | { type: "failed"; error: string }
  | { type: "finished" };

export type Expert = {
  /** フォルダーの名前 */
  id: string;
  name: string;
  description: string;
  model: string | null;
  /** 設定に誤りがあって使えないときの理由 */
  problem: string | null;
};

/** 頼んだ会話と、その中で頼んだツールの呼び出し */
export type RequestOrigin = { chatId: string; callId: string };

/** 専門家への1件の依頼。依頼ごとに1つの会話になる */
export type ExpertRequest = {
  /** 専門家のid */
  expert: string;
  /** 作業中、利用者の返事待ち、完了 */
  state: "working" | "waiting" | "done";
  /** 専門家が残した一行の結論 */
  conclusion?: string;
  askedBy?: RequestOrigin;
  /** 返事を待っている承認。頼んだ会話からも答えられるように入れておく */
  approvals: Approval[];
};

/** 履歴の1行分 */
export type ChatSummary = {
  id: string;
  title: string;
  /** ISO 8601形式の日時 */
  updatedAt: string;
  /** 検索で見つかった部分の抜粋 */
  excerpt?: string;
  /** 専門家との会話のとき */
  request?: ExpertRequest;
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
  usage: { input: 0, cached: 0, output: 0, credits: 0 },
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
    case "used":
      return { ...state, usage: addUsage(state.usage, event.usage) };
    case "failed":
      return { ...state, error: event.error };
    case "finished":
      return { ...state, running: false, activity: null };
  }
}

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    input: a.input + b.input,
    cached: a.cached + b.cached,
    output: a.output + b.output,
    credits: a.credits + b.credits,
  };
}

/** 同じidのメッセージがあれば置き換え、なければ末尾に足す。 */
function withMessage(state: ChatState, message: Message): ChatState {
  const index = state.messages.findLastIndex((m) => m.id === message.id);
  const messages =
    index === -1 ? [...state.messages, message] : state.messages.with(index, message);
  return { ...state, messages };
}
