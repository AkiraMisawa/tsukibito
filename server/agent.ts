import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { CopilotClient, type ResumeSessionConfig } from "@github/copilot-sdk";
import type { ChatSummary, ExpertRequest, Models, RequestOrigin } from "../shared/chat.ts";
import { Chat, type Question } from "./chat.ts";
import { copilotDirectory, copilotEnv, type Config } from "./config.ts";
import { Experts, type ExpertProfile } from "./experts.ts";
import { History } from "./history.ts";
import { expertInstructions, managerInstructions } from "./instructions.ts";
import { mcpServers } from "./mcp.ts";
import { azureModels, azureOptions, copilotOptions, putFirst } from "./models.ts";
import type { Access } from "./permissions.ts";
import { Requests, type RequestRecord } from "./requests.ts";
import { expertTools, managerTools } from "./tools.ts";

/** 誰も見ていない会話を閉じるまでの時間。閉じても、開けば続きから話せる。 */
const UNUSED_LIMIT_MS = 5 * 60_000;
const SWEEP_INTERVAL_MS = 60_000;

/**
 * ツールが多いときは、使うものだけをtool_search_toolで読み込む。
 * ツールの説明は毎回送られるので、MCPサーバーを何本もつなぐと大きな差になる。
 */
const COMMON_TOOLS = ["builtin:web_fetch", "builtin:tool_search_tool", "mcp:*", "custom:*"];
/** MCPのツールの長い結果はファイルに書き出されるので、それを読むために使う */
const RESULT_TOOLS = ["builtin:view", "builtin:grep"];
/** モデルが扱える長さのこの割合まで会話が伸びたら、裏で要約して短くする */
const SUMMARIZE_AT = 0.5;
/** 読み書きできる範囲はpermissions.tsで決める */
const EXPERT_TOOLS = [
  ...COMMON_TOOLS,
  ...["skill", "view", "grep", "glob", "create", "edit"].map((name) => `builtin:${name}`),
];

type ExpertTask = { expert: string; title: string; message: string; request?: string };

/** 会話ごとに変わる設定。専門家との会話でなければexpertはnull */
type Role = { expert: ExpertProfile | null; access: Access; config: ResumeSessionConfig };

/** Copilot SDKの実行部分を起動し、会話を作ったり開いたりする。 */
export class Agent {
  readonly history: History;
  readonly experts: Experts;
  readonly requests: Requests;
  readonly #client: CopilotClient;
  readonly #config: Config;
  readonly #commonConfig: ResumeSessionConfig;
  /** ツールの長い結果を書き出すフォルダー */
  readonly #resultsDirectory: string;
  readonly #chats = new Map<string, Chat>();
  readonly #opening = new Map<string, Promise<Chat | undefined>>();
  readonly #closing = new Map<string, Promise<void>>();
  readonly #sweeper: NodeJS.Timeout;

  private constructor(config: Config, home: string) {
    this.#config = config;
    const workspace = join(home, "workspace");
    mkdirSync(workspace, { recursive: true });
    this.#resultsDirectory = join(home, "results");
    rmSync(this.#resultsDirectory, { recursive: true, force: true });
    mkdirSync(this.#resultsDirectory);
    this.experts = new Experts(config, home);
    this.requests = new Requests(join(home, "requests.json"));
    this.#commonConfig = {
      ...azureModels(config),
      clientName: "tsukibito",
      streaming: true,
      mcpServers: mcpServers(config),
      availableTools: COMMON_TOOLS,
      toolSearch: { enabled: true },
      infiniteSessions: { backgroundCompactionThreshold: SUMMARIZE_AT },
      largeOutput: { outputDirectory: this.#resultsDirectory },
      onPermissionRequest: async (request, { sessionId }) =>
        this.#chats.get(sessionId)?.review(request) ?? { kind: "user-not-available" },
      workingDirectory: workspace,
    };
    this.#client = new CopilotClient({
      // SDKが既定で有効にするツールや設定の読み込みをすべて切り、使うものだけを足していく。
      mode: "empty",
      baseDirectory: copilotDirectory(home),
      workingDirectory: workspace,
      env: copilotEnv(config, home),
    });
    this.history = new History(this.#client);
    this.#sweeper = setInterval(() => void this.#closeUnused(), SWEEP_INTERVAL_MS);
  }

  static async start(config: Config, home: string): Promise<Agent> {
    const agent = new Agent(config, home);
    await agent.#client.start();
    return agent;
  }

  async models(): Promise<Models> {
    const azure = azureOptions(this.#config);
    const auth = await this.#client.getAuthStatus();
    if (!auth.isAuthenticated) {
      return { options: azure, copilotAccount: null, copilotProblem: null };
    }

    const copilotAccount = auth.login ?? "ログイン済み";
    try {
      const options = [...azure, ...copilotOptions(await this.#client.listModels())];
      const { defaultModel } = this.#config;
      return { options: putFirst(options, defaultModel), copilotAccount, copilotProblem: null };
    } catch (error) {
      // 会社の設定などでCopilotだけ使えないことがある。Azure OpenAIは使えるようにしておく。
      const copilotProblem = (error as Error).message;
      return { options: azure, copilotAccount, copilotProblem };
    }
  }

  /** 会話を新しい順に返す。queryがあれば、その言葉を含むものだけにする。 */
  async chats(query = ""): Promise<ChatSummary[]> {
    const found = await (query.trim()
      ? this.history.search(query, (id) => this.#label(id))
      : this.history.list());
    return found.map((chat) => {
      const record = this.requests.get(chat.id);
      if (!record) return chat;
      return { ...chat, title: record.title ?? chat.title, request: this.#progress(chat.id, record) };
    });
  }

  /** 会話を始める。requestを渡すと、その専門家への依頼になる。 */
  async create(model: string, request?: RequestRecord): Promise<Chat> {
    const { expert, access, config } = this.#role(request?.expert);
    const session = await this.#client.createSession({ ...config, model: expert?.model ?? model });
    if (request) this.requests.set(session.sessionId, request);
    const chat = await Chat.open(session, access);
    this.#chats.set(chat.id, chat);
    return chat;
  }

  /** 会話を開く。なければundefinedを返す。 */
  async open(id: string): Promise<Chat | undefined> {
    await this.#closing.get(id);
    const opened = this.#chats.get(id) ?? this.#opening.get(id);
    if (opened) return opened;

    // 同じ会話を同時に2回再開しないよう、待っている間も登録しておく。
    const opening = this.#resume(id).finally(() => this.#opening.delete(id));
    this.#opening.set(id, opening);
    return opening;
  }

  /** 続きを送る前に呼ぶ。専門家がもう一度片付けるまで、完了ではなくなる。 */
  reopenRequest(id: string): void {
    const record = this.requests.get(id);
    if (record?.done) this.requests.set(id, { ...record, done: false });
  }

  finishRequest(id: string, conclusion?: string): void {
    const record = this.requests.get(id);
    if (!record) throw new Error("専門家への依頼ではありません");
    this.requests.set(id, { ...record, done: true, conclusion: conclusion ?? record.conclusion });
  }

  /** tsukibitoの代わりに専門家へ頼み、返事が書かれるまで待つ。 */
  async askExpert(task: ExpertTask, origin: RequestOrigin, signal?: AbortSignal): Promise<string> {
    const model = this.#chats.get(origin.chatId)!.state.model!;
    const chat = await (task.request
      ? this.#openRequest(task.request, task.expert)
      : this.create(model, { ...task, askedBy: origin, done: false }));

    // 頼んだ会話を止めたら、専門家の作業も止める。
    const stop = () => void chat.stop();
    signal?.addEventListener("abort", stop);
    try {
      this.reopenRequest(chat.id);
      await chat.run(task.message, chat.state.model ?? model);
    } finally {
      signal?.removeEventListener("abort", stop);
    }

    const { messages, error } = chat.state;
    const answer = messages.findLast(({ role }) => role === "assistant")?.text;
    const state = this.requests.get(chat.id)?.done ? "完了" : "利用者の返事か、追加の情報を待っている";
    return `依頼のid: ${chat.id}\n状態: ${state}\n\n${error ? `失敗しました: ${error}` : answer}`;
  }

  /** 会話を開いている利用者に尋ね、許可されたかどうかを返す。 */
  async confirm(chatId: string, question: Question): Promise<boolean> {
    return this.#chats.get(chatId)!.confirm(question);
  }

  /** 会話を、保存された内容ごと消す。元には戻せない。 */
  async delete(id: string): Promise<void> {
    await this.#closing.get(id);
    const chat = this.#chats.get(id) ?? (await this.#opening.get(id));
    this.#chats.delete(id);
    await chat?.close();
    await this.#client.deleteSession(id);
    this.requests.delete(id);
  }

  async stop(): Promise<void> {
    clearInterval(this.#sweeper);
    await this.#client.stop();
  }

  async #resume(id: string): Promise<Chat | undefined> {
    if (!(await this.#client.getSessionMetadata(id))) return undefined;
    const { access, config } = this.#role(this.requests.get(id)?.expert);
    const chat = await Chat.open(await this.#client.resumeSession(id, config), access);
    this.#chats.set(id, chat);
    return chat;
  }

  async #openRequest(id: string, expert: string): Promise<Chat> {
    const chat = this.requests.get(id)?.expert === expert ? await this.open(id) : undefined;
    if (!chat) throw new Error(`「${expert}」への依頼 ${id} はありません`);
    if (chat.state.running) throw new Error("この依頼は作業中です。終わってから頼んでください");
    return chat;
  }

  /** まとめ役か、指定された専門家としての設定。フォルダーの変更が効くように、開くたびに作る。 */
  #role(expertId: string | undefined): Role {
    const { instructions } = this.#config;
    if (expertId === undefined) {
      const servers = Object.keys(this.#config.mcpServers);
      const systemMessage = managerInstructions(this.experts.list(), servers, instructions);
      const access = { directory: null, folders: [this.#resultsDirectory] };
      const config = {
        ...this.#commonConfig,
        systemMessage,
        tools: managerTools(this),
        availableTools: servers.length > 0 ? [...COMMON_TOOLS, ...RESULT_TOOLS] : COMMON_TOOLS,
      };
      return { expert: null, access, config };
    }

    const expert = this.experts.get(expertId);
    const { mcpServers = {} } = this.#commonConfig;
    const allowed = Object.entries(mcpServers).filter(
      ([name]) => expert.mcpServers?.includes(name) ?? true,
    );
    const config = {
      ...this.#commonConfig,
      systemMessage: expertInstructions(expert, instructions),
      tools: expertTools(this, expert.id),
      availableTools: EXPERT_TOOLS,
      mcpServers: Object.fromEntries(allowed),
      enableSkills: true,
      skillDirectories: [join(expert.directory, "skills")],
      workingDirectory: expert.directory,
    };
    const access = {
      directory: expert.directory,
      folders: [...expert.folders, this.#resultsDirectory],
    };
    return { expert, access, config };
  }

  /** 会話の本文にはない、依頼の題名と結論 */
  #label(id: string): string {
    const { title = "", conclusion = "" } = this.requests.get(id) ?? {};
    return `${title} ${conclusion}`;
  }

  #progress(id: string, { expert, askedBy, conclusion, done }: RequestRecord): ExpertRequest {
    const { running = false, approvals = [] } = this.#chats.get(id)?.state ?? {};
    const working = running && approvals.length === 0;
    const state = working ? "working" : done && !running ? "done" : "waiting";
    return { expert, askedBy, conclusion, state, approvals };
  }

  /** 会話ごとにMCPサーバーが起動するので、使っていない会話は閉じて止める。 */
  async #closeUnused(): Promise<void> {
    for (const [id, chat] of this.#chats) {
      if (Date.now() - chat.lastUsedAt < UNUSED_LIMIT_MS) continue;
      this.#chats.delete(id);
      // 閉じ終わる前に開き直されたら、終わるまで待ってもらう。
      const closing = chat
        .close()
        .catch((error) => console.error("会話を閉じられませんでした", error))
        .finally(() => this.#closing.delete(id));
      this.#closing.set(id, closing);
      await closing;
    }
  }
}
