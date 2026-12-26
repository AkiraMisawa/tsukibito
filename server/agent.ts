import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  CopilotClient,
  type CopilotSession,
  type ResumeSessionConfig,
} from "@github/copilot-sdk";
import type {
  ChatSummary,
  ExpertRequest,
  ModelOption,
  Models,
  Question,
  RequestOrigin,
} from "../shared/chat.ts";
import { closestEffort, type Effort } from "../shared/effort.ts";
import type { Problem } from "../shared/problems.ts";
import { CopilotAccounts } from "./accounts.ts";
import { Chat } from "./chat.ts";
import { copilotDirectory, copilotEnv, type Config } from "./config.ts";
import { toProblem, UserError } from "./errors.ts";
import { Experts, type ExpertProfile } from "./experts.ts";
import { GraphStore } from "./graphStore.ts";
import { History } from "./history.ts";
import { expertInstructions, managerInstructions } from "./instructions.ts";
import { mcpServers, UNWANTED_SERVERS } from "./mcp.ts";
import { azureModelId, azureModels, azureOptions, copilotOptions, putFirst } from "./models.ts";
import type { Access } from "./permissions.ts";
import { Requests, type RequestRecord } from "./requests.ts";
import { expertTools, managerTools } from "./tools.ts";
import { Triggers, type TriggerStart } from "./triggers.ts";
import { UsageLog } from "./usageLog.ts";

/** How long a conversation that nobody looks at stays open. It can be continued after that too. */
const UNUSED_LIMIT_MS = 5 * 60_000;
const SWEEP_INTERVAL_MS = 60_000;

/**
 * Descriptions of tools are sent every time. So the model loads those of MCP servers, and our own
 * that are rarely needed, through tool_search_tool.
 */
const COMMON_TOOLS = ["builtin:web_fetch", "builtin:tool_search_tool", "mcp:*", "custom:*"];
/** To read long results of MCP tools, which are written to files */
const RESULT_TOOLS = ["builtin:view", "builtin:grep"];
/** Conversations are summarized in the background once they fill this share of the context */
const SUMMARIZE_AT = 0.5;
/** permissions.ts decides what they may read and write */
const EXPERT_TOOLS = [
  ...COMMON_TOOLS,
  ...["skill", "view", "grep", "glob", "create", "edit"].map((name) => `builtin:${name}`),
];

type ExpertTask = {
  expert: string;
  title: string;
  message: string;
  request?: string;
  effort?: Effort;
};

/** What depends on who the user talks to. `expert` is null for tsukibito itself */
type Role = { expert: ExpertProfile | null; access: Access; config: ResumeSessionConfig };

/** Runs the Copilot SDK, and creates and opens conversations. */
export class Agent {
  readonly history: History;
  readonly experts: Experts;
  readonly requests: Requests;
  readonly graphs: GraphStore;
  readonly usage: UsageLog;
  readonly triggers: Triggers;
  readonly accounts: CopilotAccounts;
  readonly #client: CopilotClient;
  readonly #config: Config;
  readonly #commonConfig: ResumeSessionConfig;
  /** Long results of tools are written here */
  readonly #resultsDirectory: string;
  readonly #chats = new Map<string, Chat>();
  readonly #opening = new Map<string, Promise<Chat | undefined>>();
  readonly #closing = new Map<string, Promise<void>>();
  readonly #sweeper: NodeJS.Timeout;
  #stopping = false;

  private constructor(config: Config, home: string, onSignedIn: () => void) {
    this.#config = config;
    const workspace = join(home, "workspace");
    mkdirSync(workspace, { recursive: true });
    this.#resultsDirectory = join(home, "results");
    rmSync(this.#resultsDirectory, { recursive: true, force: true });
    mkdirSync(this.#resultsDirectory);
    this.experts = new Experts(config, home);
    this.requests = new Requests(join(home, "requests.json"));
    this.graphs = new GraphStore(join(home, "graphs"));
    this.usage = new UsageLog(join(home, "usage"));
    this.triggers = new Triggers(home, (trigger, files) => this.#startTrigger(trigger, files));
    this.#commonConfig = {
      ...azureModels(config),
      clientName: "tsukibito",
      streaming: true,
      mcpServers: mcpServers(config),
      disabledMcpServers: UNWANTED_SERVERS,
      availableTools: COMMON_TOOLS,
      toolSearch: { enabled: true, deferThreshold: 0 },
      infiniteSessions: { backgroundCompactionThreshold: SUMMARIZE_AT },
      largeOutput: { outputDirectory: this.#resultsDirectory },
      onPermissionRequest: async (request, { sessionId }) =>
        this.#chats.get(sessionId)?.review(request) ?? { kind: "user-not-available" },
      workingDirectory: workspace,
    };
    this.#client = new CopilotClient({
      // Turns off all the tools and settings the SDK would load by itself. We add what we need.
      mode: "empty",
      baseDirectory: copilotDirectory(home),
      workingDirectory: workspace,
      env: copilotEnv(config, home),
    });
    this.history = new History(this.#client);
    this.accounts = new CopilotAccounts(this.#client, config.copilot.host, onSignedIn);
    this.#sweeper = setInterval(() => void this.#closeUnused(), SWEEP_INTERVAL_MS);
  }

  /** `onSignedIn` is called when a new account can be used, which takes a new agent. */
  static async start(config: Config, home: string, onSignedIn = () => {}): Promise<Agent> {
    const agent = new Agent(config, home, onSignedIn);
    await agent.#client.start();
    agent.triggers.start();
    return agent;
  }

  /** Whether a reply is in progress in any conversation */
  get busy(): boolean {
    return [...this.#chats.values()].some(({ state }) => state.running);
  }

  async models(): Promise<Models> {
    // One supplier can fail, for example because of a company policy. Keep the other one.
    const results = await Promise.allSettled([
      (async () => azureOptions(this.#config))(),
      this.#copilotModels(),
    ]);
    const options = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
    const problems = results.flatMap((result) =>
      result.status === "rejected" ? toProblem(result.reason) : [],
    );
    return { options: putFirst(options, this.#config.defaultModel), problems };
  }

  /** Newest first. With a query, only conversations that contain its words. */
  async chats(query = ""): Promise<ChatSummary[]> {
    const found = await (query.trim()
      ? this.history.search(query, (id) => this.#label(id))
      : this.history.list());
    return found.map((chat) => {
      const record = this.requests.get(chat.id);
      if (!record) {
        const { approvals = [] } = this.#chats.get(chat.id)?.state ?? {};
        return approvals.length > 0 ? { ...chat, questions: approvals } : chat;
      }
      return { ...chat, title: record.title ?? chat.title, request: this.#progress(chat.id, record) };
    });
  }

  /** Starts a conversation, with an expert if `request` is given. */
  async create(model: string, request?: RequestRecord): Promise<Chat> {
    const { expert, access, config } = this.#role(request);
    const session = await this.#client.createSession({ ...config, model: expert?.model ?? model });
    if (request) this.requests.set(session.sessionId, request);
    return this.#openChat(session, access);
  }

  /** Opens a conversation. Returns undefined if it doesn't exist. */
  async open(id: string): Promise<Chat | undefined> {
    await this.#closing.get(id);
    const opened = this.#chats.get(id) ?? this.#opening.get(id);
    if (opened) return opened;

    // Others who open it in the meantime share this attempt instead of resuming it twice.
    const opening = this.#resume(id).finally(() => this.#opening.delete(id));
    this.#opening.set(id, opening);
    return opening;
  }

  /** Called before a new message. The request is then not done until the expert finishes again. */
  reopenRequest(id: string): void {
    const record = this.requests.get(id);
    if (record?.done || record?.problem) {
      this.requests.set(id, { ...record, done: false, problem: undefined });
    }
  }

  /** Called when the user opens a conversation. */
  markRead(id: string): void {
    const record = this.requests.get(id);
    if (record?.unread) this.requests.set(id, { ...record, unread: undefined });
  }

  finishRequest(id: string, conclusion?: string): void {
    const record = this.requests.get(id);
    if (!record) throw new UserError("chat-not-found", undefined, 404);
    this.requests.set(id, { ...record, done: true, conclusion: conclusion ?? record.conclusion });
  }

  /** Asks an expert on behalf of tsukibito and waits for the reply. */
  async askExpert(task: ExpertTask, origin: RequestOrigin, signal?: AbortSignal): Promise<string> {
    const { state: asker, automatic } = this.#chats.get(origin.chatId)!;
    const chat = await (task.request
      ? this.#openRequest(task.request, task.expert)
      : this.create(asker.model!, {
          expert: task.expert,
          title: task.title,
          askedBy: origin,
          done: false,
        }));

    // When the user stops the conversation that asks, the expert stops too.
    const stop = () => void chat.stop();
    signal?.addEventListener("abort", stop);
    try {
      const model = chat.state.model ?? asker.model!;
      const usual = task.request ? chat.state.effort : this.#usualEffort(task.expert);
      const effort = await this.#closestEffort(task.effort ?? usual, model);
      signal?.throwIfAborted();
      this.reopenRequest(chat.id);
      await chat.run(task.message, model, { effort, automatic });
    } finally {
      signal?.removeEventListener("abort", stop);
    }

    const { messages, error } = chat.state;
    const answer = messages.findLast(({ role }) => role === "assistant")?.text;
    const state = this.requests.get(chat.id)?.done ? "done" : "waiting for the user or for more input";
    return `Request id: ${chat.id}\nState: ${state}\n\n${error ? `Failed: ${error}` : answer}`;
  }

  /** Asks the user in a conversation and returns whether they agree. */
  async confirm(chatId: string, question: Question): Promise<boolean> {
    return this.#chats.get(chatId)!.confirm(question);
  }

  /** Deletes a conversation for good, including what is saved. */
  async delete(id: string): Promise<void> {
    await this.#closing.get(id);
    const chat = this.#chats.get(id) ?? (await this.#opening.get(id));
    this.#chats.delete(id);
    await chat?.close();
    await this.#client.deleteSession(id);
    this.requests.delete(id);
    this.graphs.delete(id);
  }

  async stop(): Promise<void> {
    this.#stopping = true;
    clearInterval(this.#sweeper);
    this.triggers.stop();
    await Promise.all([...this.#chats.values()].map((chat) => chat.close()));
    await this.accounts.close();
    await this.#client.stop();
  }

  /** Asks an expert without the user. Each run is a request of its own. */
  async #startTrigger(
    { id, expert, title, message, effort, maxTokens }: Parameters<TriggerStart>[0],
    files: string[],
  ): ReturnType<TriggerStart> {
    const { options, problems } = await this.models();
    const model = this.experts.get(expert).model ?? options[0]?.id;
    if (!model) throw new UserError(problems[0]?.code ?? "no-model", problems[0]?.detail);
    const problem = { code: "interrupted" } as const;
    const chat = await this.create(model, { expert, title, trigger: id, done: false, problem });
    const text = [message, files.join("\n")].filter(Boolean).join("\n\n");
    const wanted = effort ?? this.#usualEffort(expert);
    return { chatId: chat.id, finished: this.#runAlone(chat, text, wanted, maxTokens) };
  }

  async #runAlone(
    chat: Chat,
    text: string,
    wanted: Effort | null,
    maxTokens: number,
  ): Promise<void> {
    const model = chat.state.model!;
    const effort = await this.#closestEffort(wanted, model);
    let used = 0;
    const unsubscribe = chat.subscribe((event) => {
      if (event.type !== "used") return;
      used += event.usage.input + event.usage.output;
      if (used > maxTokens) void chat.stop();
    });
    await chat.run(text, model, { effort, automatic: true }).finally(unsubscribe);

    const record = this.requests.get(chat.id);
    // The user may have deleted it. When the app stops, the record already says so.
    if (!record || this.#stopping) return;
    const { error } = chat.state;
    const problem: Problem | undefined =
      used > maxTokens && !record.done
        ? { code: "token-limit", detail: String(maxTokens) }
        : error
          ? { code: "unexpected", detail: error }
          : undefined;
    this.requests.set(chat.id, { ...record, problem, unread: !chat.watched || undefined });
  }

  #usualEffort(expert: string): Effort | null {
    return this.experts.get(expert).effort ?? this.#config.defaultEffort ?? null;
  }

  async #closestEffort(wanted: Effort | null, model: string): Promise<Effort | null> {
    if (!wanted) return null;
    const { options } = await this.models();
    return closestEffort(wanted, options.find(({ id }) => id === model)?.efforts ?? []);
  }

  async #copilotModels(): Promise<ModelOption[]> {
    if (!(await this.#isSignedIn())) return [];
    try {
      return copilotOptions(await this.#client.listModels());
    } catch (error) {
      throw new UserError("copilot-failed", (error as Error).message);
    }
  }

  /** Copilot falls back to the sign-in of the GitHub CLI, which is meant for something else. */
  async #isSignedIn(): Promise<boolean> {
    const { isAuthenticated, authType } = await this.#client.getAuthStatus();
    return isAuthenticated && authType !== "gh-cli";
  }

  async #resume(id: string): Promise<Chat | undefined> {
    if (!(await this.#client.getSessionMetadata(id))) return undefined;
    const { access, config } = this.#role(this.requests.get(id));
    const session = await this.#client.resumeSession(id, config);
    return this.#openChat(session, access);
  }

  async #openChat(session: CopilotSession, access: Access): Promise<Chat> {
    const id = session.sessionId;
    const chat = await Chat.open(session, {
      access,
      readGraph: (graphId) => this.graphs.read(id, graphId),
      checkModel: async (model) => {
        if (azureModelId(model) === null && !(await this.#isSignedIn())) {
          throw new UserError("copilot-failed", "Not signed in to GitHub");
        }
      },
      onUsed: ({ models, ...usage }, { state, automatic }) => {
        const azureModel = azureModelId(state.model!);
        this.usage.add({
          ...usage,
          // Azure OpenAI reports the name of the deployment, and "auto" what Copilot chose.
          model: azureModel ?? models[0]!,
          provider: azureModel === null ? "copilot" : "azure",
          chatId: id,
          expert: this.requests.get(id)?.expert ?? null,
          automatic,
        });
      },
    });
    this.#chats.set(id, chat);
    return chat;
  }

  async #openRequest(id: string, expert: string): Promise<Chat> {
    const chat = this.requests.get(id)?.expert === expert ? await this.open(id) : undefined;
    if (!chat) throw new Error(`There is no request ${id} to "${expert}"`);
    if (chat.state.running) throw new Error("The request is in progress. Ask again when it has finished");
    return chat;
  }

  /** Built each time a conversation opens, so that changes in the folder take effect. */
  #role({ expert: expertId, trigger }: Partial<RequestRecord> = {}): Role {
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
    const automatic = trigger !== undefined;
    const { mcpServers = {} } = this.#commonConfig;
    const allowed = Object.entries(mcpServers).filter(
      ([name]) => expert.mcpServers?.includes(name) ?? true,
    );
    const config = {
      ...this.#commonConfig,
      systemMessage: expertInstructions(expert, automatic, instructions),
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

  /** The title and conclusion of a request, which are not part of the messages */
  #label(id: string): string {
    const { title = "", conclusion = "" } = this.requests.get(id) ?? {};
    return `${title} ${conclusion}`;
  }

  #progress(id: string, record: RequestRecord): ExpertRequest {
    const { expert, askedBy, trigger, conclusion, done, problem, unread } = record;
    const { running = false, approvals = [] } = this.#chats.get(id)?.state ?? {};
    const working = running && approvals.length === 0;
    const state = working ? "working" : done && !running ? "done" : "waiting";
    return {
      ...{ expert, askedBy, trigger, conclusion, state, approvals, unread },
      problem: running ? undefined : problem,
    };
  }

  /** Each open conversation runs its own MCP servers, so the unused ones are closed. */
  async #closeUnused(): Promise<void> {
    for (const [id, chat] of this.#chats) {
      if (Date.now() - chat.lastUsedAt < UNUSED_LIMIT_MS) continue;
      this.#chats.delete(id);
      // If someone opens it again in the meantime, they wait until it is closed.
      const closing = chat
        .close()
        .catch((error) => console.error("Could not close a conversation", error))
        .finally(() => this.#closing.delete(id));
      this.#closing.set(id, closing);
      await closing;
    }
  }
}
