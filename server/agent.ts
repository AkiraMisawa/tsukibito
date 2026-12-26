import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { CopilotClient, type ResumeSessionConfig, type SystemMessageConfig } from "@github/copilot-sdk";
import type { Models } from "../shared/chat.ts";
import { Chat } from "./chat.ts";
import { copilotDirectory, copilotEnv, type Config } from "./config.ts";
import { History } from "./history.ts";
import { mcpServers } from "./mcp.ts";
import { azureModels, azureOptions, copilotOptions, putFirst } from "./models.ts";

/** 誰も見ていない会話を閉じるまでの時間。閉じても、開けば続きから話せる。 */
const UNUSED_LIMIT_MS = 5 * 60_000;
const SWEEP_INTERVAL_MS = 60_000;

const IDENTITY = `あなたは「tsukibito」です。芸人に付くマネージャーのように、利用者の仕事が滞りなく進むよう支えます。
- 利用者の言葉で、結論から簡潔に答える
- 分からないことは分からないと言い、推測には推測と書く
- 相場、天気、ニュースのように変わりやすいことは、公開されているページを開いて確かめ、そのURLを添える
- 次に必要になりそうなことに気づいたら、一言で知らせる`;

/** Copilot SDKの実行部分を起動し、会話を作ったり開いたりする。 */
export class Agent {
  readonly history: History;
  readonly #client: CopilotClient;
  readonly #config: Config;
  readonly #sessionConfig: ResumeSessionConfig;
  readonly #chats = new Map<string, Promise<Chat>>();
  readonly #closing = new Map<string, Promise<void>>();
  readonly #sweeper: NodeJS.Timeout;

  private constructor(config: Config, home: string) {
    this.#config = config;
    const workspace = join(home, "workspace");
    mkdirSync(workspace, { recursive: true });
    this.#sessionConfig = {
      ...azureModels(config),
      clientName: "tsukibito",
      streaming: true,
      mcpServers: mcpServers(config),
      availableTools: ["builtin:web_fetch", "mcp:*"],
      onPermissionRequest: async (request, { sessionId }) => {
        const chat = await this.#chats.get(sessionId);
        return chat ? chat.ask(request) : { kind: "user-not-available" };
      },
      workingDirectory: workspace,
      systemMessage: systemMessage(config.instructions),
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

  async create(model: string): Promise<Chat> {
    const session = await this.#client.createSession({ ...this.#sessionConfig, model });
    const chat = await Chat.open(session);
    this.#chats.set(chat.id, Promise.resolve(chat));
    return chat;
  }

  /** 会話を開く。なければundefinedを返す。 */
  async open(id: string): Promise<Chat | undefined> {
    await this.#closing.get(id);
    const opened = this.#chats.get(id);
    if (opened) return opened;

    const saved = await this.#client.getSessionMetadata(id);
    if (!saved) return undefined;

    // 同じ会話を同時に2回再開しないよう、待っている間も登録しておく。
    const opening =
      this.#chats.get(id) ??
      this.#client.resumeSession(id, this.#sessionConfig).then((session) => Chat.open(session));
    this.#chats.set(id, opening);
    opening.catch(() => this.#chats.delete(id));
    return opening;
  }

  /** 会話を、保存された内容ごと消す。元には戻せない。 */
  async delete(id: string): Promise<void> {
    await this.#closing.get(id);
    const chat = await this.#chats.get(id);
    this.#chats.delete(id);
    await chat?.close();
    await this.#client.deleteSession(id);
  }

  async stop(): Promise<void> {
    clearInterval(this.#sweeper);
    await this.#client.stop();
  }

  /** 会話ごとにMCPサーバーが起動するので、使っていない会話は閉じて止める。 */
  async #closeUnused(): Promise<void> {
    for (const [id, opening] of this.#chats) {
      const chat = await opening.catch(() => null);
      if (!chat || Date.now() - chat.lastUsedAt < UNUSED_LIMIT_MS) continue;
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

/** SDKはモデルに現在時刻をUTCで伝えるので、利用者の時間帯を補う。 */
function identity(): string {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return `${IDENTITY}
- 利用者の時間帯は ${timeZone}。日時はこの時間帯に直して書く`;
}

/** SDKの指示はコーディング用なので、安全に関する部分だけ残して入れ替える。 */
function systemMessage(instructions: string): SystemMessageConfig {
  const remove = { action: "remove" } as const;
  return {
    mode: "customize",
    sections: {
      identity: { action: "replace", content: identity() },
      tone: remove,
      tool_efficiency: remove,
      environment_context: remove,
      code_change_rules: remove,
      guidelines: remove,
      tool_instructions: remove,
      last_instructions: remove,
    },
    ...(instructions && { content: instructions }),
  };
}
