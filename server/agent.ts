import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type {
  ChatSummary,
  ExpertFolder,
  ExpertRequest,
  Models,
  Question,
  RequestOrigin,
} from "../shared/chat.ts";
import { closestEffort, type Effort } from "../shared/effort.ts";
import { azureModelId, providerOf, putFirst } from "../shared/models.ts";
import type { Problem } from "../shared/problems.ts";
import { Chat } from "./chat.ts";
import { ClaudeEngine } from "./claude/engine.ts";
import type { Config } from "./config.ts";
import type { CopilotAccounts } from "./copilot/accounts.ts";
import { CopilotEngine } from "./copilot/engine.ts";
import type { Engine, EngineHooks, Role, Session } from "./engine.ts";
import { Engines } from "./engines.ts";
import { UserError } from "./errors.ts";
import { Experts, type ExpertChoices } from "./experts.ts";
import { GraphStore } from "./graphStore.ts";
import { History } from "./history.ts";
import { expertInstructions, managerInstructions } from "./instructions.ts";
import { mcpServers } from "./mcp.ts";
import type { Access } from "./permissions.ts";
import { Repositories } from "./repositories.ts";
import { Requests, type RequestRecord } from "./requests.ts";
import { expertTools, managerTools } from "./tools.ts";
import { Triggers, type TriggerStart } from "./triggers.ts";
import { UsageLog } from "./usageLog.ts";

/** How long a conversation that nobody looks at stays open. It can be continued after that too. */
const UNUSED_LIMIT_MS = 5 * 60_000;
const SWEEP_INTERVAL_MS = 60_000;

type ExpertTask = {
  expert: string;
  title: string;
  message: string;
  request?: string;
  effort?: Effort;
};

type AgentOptions = {
  /** Called when a new account can be used, which takes a new agent */
  onSignedIn?: () => void;
  choices: ExpertChoices;
};

/** What a conversation is opened with */
type Opening = { role: Role; access: Access };

/** Creates and opens conversations with tsukibito and the experts. */
export class Agent {
  readonly history: History;
  readonly experts: Experts;
  readonly requests: Requests;
  readonly graphs: GraphStore;
  readonly repositories: Repositories;
  readonly usage: UsageLog;
  readonly triggers: Triggers;
  readonly accounts: CopilotAccounts;
  readonly #engine: Engine;
  readonly #home: string;
  readonly #config: Config;
  readonly #mcpServers: Config["mcpServers"];
  readonly #chats = new Map<string, Chat>();
  #creating = 0;
  readonly #opening = new Map<string, Promise<Chat | undefined>>();
  readonly #closing = new Map<string, Promise<void>>();
  readonly #sweeper: NodeJS.Timeout;
  #stopping = false;

  private constructor(
    config: Config,
    home: string,
    { onSignedIn = () => {}, choices }: AgentOptions,
  ) {
    this.#home = home;
    this.#config = config;
    this.#mcpServers = mcpServers(config);
    this.experts = new Experts(config, home, choices);
    this.requests = new Requests(join(home, "requests.json"));
    this.graphs = new GraphStore(join(home, "graphs"));
    this.repositories = new Repositories(home, config.gitPath);
    this.usage = new UsageLog(join(home, "usage"));
    this.triggers = new Triggers(home, (trigger, files) => this.#startTrigger(trigger, files));
    const hooks: EngineHooks = {
      review: async (chatId, action) =>
        (await this.#chats.get(chatId)?.review(action)) ?? {
          allowed: false,
          reason: "The user is not available.",
        },
      readGraph: (chatId, graphId) => this.graphs.read(chatId, graphId),
    };
    const copilot = new CopilotEngine(config, home, hooks, onSignedIn);
    this.#engine = new Engines(new ClaudeEngine(config, home, hooks), copilot);
    this.accounts = copilot.accounts;
    this.history = new History(this.#engine);
    this.#sweeper = setInterval(() => void this.#closeUnused(), SWEEP_INTERVAL_MS);
  }

  static async start(config: Config, home: string, options: AgentOptions): Promise<Agent> {
    const agent = new Agent(config, home, options);
    await agent.#engine.start();
    agent.triggers.start();
    return agent;
  }

  /** Whether a conversation is being started, opened or answered */
  get busy(): boolean {
    if (this.#creating > 0 || this.#opening.size > 0) return true;
    return [...this.#chats.values()].some(({ state }) => state.running);
  }

  async models(): Promise<Models> {
    const { options, problems } = await this.#engine.models();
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
  async create(model: string, given?: RequestRecord): Promise<Chat> {
    const request = given && this.#withWorkspace(given);
    const { role, access } = this.#roleFor(request);
    this.#creating++;
    try {
      const session = await this.#engine.create(role, model);
      if (request) this.requests.set(session.id, request);
      return this.#openChat(session, access);
    } finally {
      this.#creating--;
    }
  }

  /** Opens a conversation. Returns undefined if it doesn't exist. */
  async open(id: string): Promise<Chat | undefined> {
    await this.#closing.get(id);
    const chat = this.#chats.get(id);
    if (chat && this.#hasOldFolders(id, chat)) await this.#close(id, chat);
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
      : this.create(this.experts.get(task.expert).usual.model ?? asker.model!, {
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
    await this.#engine.delete(id);
    const { workspace } = this.requests.get(id) ?? {};
    if (workspace) await this.repositories.remove(workspace);
    this.requests.delete(id);
    this.graphs.delete(id);
  }

  async stop(): Promise<void> {
    this.#stopping = true;
    clearInterval(this.#sweeper);
    this.triggers.stop();
    await Promise.all([...this.#chats.values()].map((chat) => chat.close()));
    await this.#engine.stop();
  }

  /** Asks an expert without the user. Each run is a request of its own. */
  async #startTrigger(
    { id, expert, title, message, effort, maxTokens }: Parameters<TriggerStart>[0],
    files: string[],
  ): ReturnType<TriggerStart> {
    const { options, problems } = await this.models();
    const model = this.experts.get(expert).usual.model ?? options[0]?.id;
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
    return this.experts.get(expert).usual.effort ?? this.#config.defaultEffort ?? null;
  }

  async #closestEffort(wanted: Effort | null, model: string): Promise<Effort | null> {
    if (!wanted) return null;
    const { options } = await this.models();
    return closestEffort(wanted, options.find(({ id }) => id === model)?.efforts ?? []);
  }

  async #resume(id: string): Promise<Chat | undefined> {
    const saved = this.requests.get(id);
    const request = saved && this.#withWorkspace(saved);
    if (request !== saved) this.requests.set(id, request!);
    const { role, access } = this.#roleFor(request);
    const session = await this.#engine.resume(id, role);
    return session && this.#openChat(session, access);
  }

  #openChat(session: Session, access: Access): Chat {
    const { id } = session;
    const chat = new Chat(session, {
      access,
      onUsed: ({ usage: { models, ...usage }, plan }, { state, automatic }) => {
        this.usage.add({
          ...usage,
          // Azure OpenAI reports the name of the deployment, and "auto" what Copilot chose.
          model: azureModelId(state.model!) ?? models[0]!,
          provider: providerOf(state.model!),
          plan,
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

  /** An expert can get its first repository after a request has begun. */
  #withWorkspace(request: RequestRecord): RequestRecord {
    if (request.workspace || this.experts.get(request.expert).repositories.length === 0) return request;
    return { ...request, workspace: randomUUID().slice(0, 8) };
  }

  /** Built each time a conversation opens, so that changes in the folder take effect. */
  #roleFor({ expert: expertId, trigger, workspace: id }: Partial<RequestRecord> = {}): Opening {
    const { instructions: extraInstructions } = this.#config;
    if (expertId === undefined) {
      const instructions = managerInstructions(this.experts.list(), Object.keys(this.#mcpServers));
      return {
        role: {
          directory: null,
          workspace: null,
          instructions,
          extraInstructions,
          tools: managerTools(this),
          mcpServers: this.#mcpServers,
        },
        access: { directory: null, folders: [], workspace: null },
      };
    }

    const expert = this.experts.get(expertId);
    const { directory, repositories } = expert;
    const folders = readableFolders(expert);
    const workspace = id === undefined ? null : this.repositories.workspace(id);
    const allowed = Object.entries(this.#mcpServers).filter(
      ([name]) => expert.mcpServers?.includes(name) ?? true,
    );
    return {
      role: {
        directory,
        workspace: workspace === null ? null : {
          directory: workspace,
          readable: [directory, ...folders, ...repositories.map((one) => this.repositories.store(one))],
          hidden: [homedir(), this.#home],
        },
        instructions: expertInstructions(expert, trigger !== undefined),
        extraInstructions,
        tools: expertTools(this, expert, id),
        mcpServers: Object.fromEntries(allowed),
      },
      access: { directory, folders, workspace },
    };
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
      if (Date.now() - chat.lastUsedAt >= UNUSED_LIMIT_MS) await this.#close(id, chat);
    }
  }

  /** If someone opens it again in the meantime, they wait until it is closed. */
  #close(id: string, chat: Chat): Promise<void> {
    this.#chats.delete(id);
    const closing = chat
      .close()
      .catch((error) => console.error("Could not close a conversation", error))
      .finally(() => this.#closing.delete(id));
    this.#closing.set(id, closing);
    return closing;
  }

  /** Whether the user has changed what the expert may read since the conversation was opened */
  #hasOldFolders(id: string, chat: Chat): boolean {
    const expert = this.experts.list().find((each) => each.id === this.requests.get(id)?.expert);
    if (!expert || expert.problem || chat.state.running) return false;
    return !isDeepStrictEqual(chat.folders, readableFolders(expert));
  }
}

function readableFolders({ folders }: { folders: ExpertFolder[] }): string[] {
  return folders.flatMap(({ path }) => path ?? []);
}
