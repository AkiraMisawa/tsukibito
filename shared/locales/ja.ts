import type { Texts } from "./en.ts";

export const ja: Texts = {
  languageName: "日本語",

  problems: {
    "attachment-too-large": (name) => `${name} は大きすぎます。1つ10MBまでです`,
    "attachment-too-long": (name) => `${name} は長すぎます。文章は20万文字までです`,
    "attachment-unreadable": (name) =>
      `${name} は読めない形式です。画像、PDF、文章のファイルを添付できます`,
    "attachments-too-large": () => "添付が多すぎます。合わせて30MBまでです",
    "approval-over": () => "この確認はもう終わっています",
    "account-unavailable": () => "このアカウントは今使えません。ログインし直してください",
    "api-key-missing": (variable) =>
      `環境変数 ${variable} にAzure OpenAIのAPIキーを入れて、起動し直してください`,
    "bad-request": () => "送られた内容の形式が正しくありません",
    busy: () => "作業中の会話があります。終わるのを待つか止めてから、もう一度試してください",
    "chat-not-found": () => "会話が見つかりません",
    "config-invalid": (reason) => `設定に誤りがあります。${reason}`,
    "copilot-failed": (reason) => `GitHub Copilotを使えません: ${reason}`,
    "expert-exists": (id) => `専門家「${id}」は既にいます`,
    "expert-not-found": (id) => `専門家「${id}」のフォルダーがありません`,
    "expert-profile-invalid": (reason) => `EXPERT.mdに誤りがあります。${reason}`,
    "expert-profile-missing": () => "フォルダーにEXPERT.mdがありません",
    "expert-settings-missing": () => "EXPERT.mdの先頭に、--- で囲んだ設定がありません",
    "mcp-server-unknown": (names) => `config.jsonにないMCPサーバーです: ${names}`,
    "mcp-variable-missing": (variable) => `MCPサーバーに使う環境変数 ${variable} がありません`,
    "mcp-needs-sign-in": () => "ブラウザでのログインが必要なサーバーにはまだ対応していません",
    "no-connection": () => "アプリにつながりません。tsukibitoが動いているか確かめてください",
    "no-secure-storage": () =>
      "このPCにはログイン情報を安全に置く場所がありません。ターミナルで `npm run login` を実行してください",
    "wrong-address": () => "このアドレスからは使えません",
    unexpected: (message) => message,
  },

  activities: {
    web_fetch: "ページを開いています",
    view: "資料を読んでいます",
    grep: "資料を探しています",
    glob: "資料を探しています",
    create: "知識を書いています",
    edit: "知識を書いています",
    skill: "手順を確かめています",
    ask_expert: "専門家の返事を待っています",
    save_expert: "専門家を作っています",
    find_requests: "過去の依頼を調べています",
    read_request: "過去の依頼を調べています",
    finish_request: "結論をまとめています",
  },
  running: (tool) => `${tool} を実行しています`,
  working: "作業しています",

  approval: {
    label: "確認",
    from: (expert, question) => `${expert}から: ${question}`,
    page: "このページを開いてもいいですか?",
    tool: (tool, server) => `${server} の ${tool} を実行してもいいですか?`,
    write: (files) => `${files} に書き込んでもいいですか?`,
    expert: (name) => `専門家「${name}」を作ってもいいですか?`,
    allow: "許可",
    allowOnce: "今回だけ許可",
    allowPage: (site) => `この会話では ${site} を許可`,
    allowTool: (tool) => `この会話では ${tool} を許可`,
    allowWrite: "この会話では知識とスキルへの書き込みを許可",
    deny: "断る",
  },

  states: { working: "作業中", waiting: "確認待ち", done: "完了" },

  composer: {
    label: "メッセージ",
    placeholder: "メッセージを入力(Shift+Enterで改行)",
    attach: "添付",
    detach: (name) => `${name} を外す`,
    send: "送る",
    stop: "止める",
    model: "モデル",
    autoModel: "自動",
  },

  sidebar: {
    label: "会話と専門家",
    toggle: "一覧",
    newChat: "新しい会話",
    search: "会話と依頼を検索",
    notFound: "見つかりませんでした",
    experts: "専門家",
    newExpert: "専門家を作る",
    chats: "会話",
    settings: "設定",
    waiting: (count) => `確認待ち ${count}件`,
  },

  chats: {
    delete: (title) => `「${title}」を削除`,
    deleteWarning: "消すと元に戻せません",
    confirmDelete: "消す",
    cancel: "やめる",

    image: (description) => `画像: ${description}`,
    finish: "完了にする",
    request: (title) => `依頼: ${title}`,
  },

  home: {
    greeting: "今日は何から片付けますか?",
    openRequests: "進んでいる依頼",
    noModels: "使えるモデルがありません。設定でGitHubにログインするか、Azure OpenAIを登録してください。",
    openSettings: "設定を開く",
    serverProblem: (server, reason) => `MCPサーバー ${server} につながりません: ${reason}`,
  },

  expert: {
    filter: "状態で絞り込む",
    all: "すべて",
    noRequests: "依頼はまだありません。下から直接頼めます",
    noMatches: "当てはまる依頼はありません",
    problem: (reason) => `この専門家は使えません。${reason}`,
    newExpertDraft: "新しい専門家を作りたい。任せたいのは、",
  },

  usage: {
    summary: (sent, cached, received) =>
      `この会話のトークン: 送信 ${sent}(うち割引 ${cached})、返答 ${received}`,
    credits: (credits) => `${credits} AIクレジット`,
  },

  settings: {
    title: "設定",
    language: "言語",
    languageAuto: "ブラウザに合わせる",
    accounts: "GitHub Copilotのアカウント",
    noAccount: "ログインしていません。",
    active: "使用中",
    use: "このアカウントを使う",
    signOut: "ログアウト",
    signIn: "GitHubにログイン",
    addAccount: "別のアカウントを追加",
    accountProblem: (reason) => `使えません: ${reason}`,
    continueSignIn: "GitHubの画面に進む",
    signInWaiting: "開いた画面で許可してください。終わるとこの画面が変わります。",
    instructions: "毎回の会話に効かせる指示",
    instructionsHint: "口調や前提など。",
    defaultModel: "新しい会話で使うモデル",
    defaultModelAuto: "おまかせ",
    expertsDirectory: "専門家のフォルダーを置く場所",
    expertsDirectoryHint:
      "業務の知識がここにたまります。会社のリポジトリなど、置いてよい場所を指してください。",
    azure: "Azure OpenAI",
    azureUrl: "エンドポイント",
    azureModels: "モデル",
    azureModelsHint:
      "1行に1つ。デプロイ名が違うときは、等号の後ろに書きます: gpt-5 = my-deployment",
    azureKeySet: (variable) => `APIキーは ${variable} から読んでいます。`,
    azureKeyMissing: (variable) =>
      `APIキーがありません。環境変数 ${variable} か .env に入れて、起動し直してください。`,
    other: (path) => `MCPサーバーなど、ほかの設定は ${path} にあります。`,
    save: "保存",
    saved: "保存しました",
  },
};
