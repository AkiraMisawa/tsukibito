import { randomUUID } from "node:crypto";
import { globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import type { McpServerStatus, ModelInfo, Options, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { ChatEvent, ChatSummary, Message, ModelOption, Models } from "../../shared/chat.ts";
import { efforts, type Effort } from "../../shared/effort.ts";
import { CLAUDE, claudeModelId } from "../../shared/models.ts";
import { claudeDirectory, claudeEnv, type Config } from "../config.ts";
import { toAnswer, type Answer, type Engine, type EngineHooks, type Prompt, type Role, type Session } from "../engine.ts";
import { toProblem, UserError } from "../errors.ts";
import { pathsIn } from "../files.ts";
import { isInside } from "../permissions.ts";
import { beforeCommands } from "../sandbox.ts";
import { ToolEvents } from "../toolEvents.ts";
import { hasPlan, isSignedIn } from "./account.ts";
import { commandHooks, endingHook, outside } from "./commands.ts";
import { Door } from "./door.ts";
import { ClaudeEvents } from "./events.ts";
import { toAction, toToolAction, withFullPaths } from "./permissions.ts";
import { hasSandbox, IN_SANDBOX, sandboxOptions } from "./sandbox.ts";
import { isSaved, restore, SavedChats, type SavedEvent } from "./savedChats.ts";
import { ClaudeSession } from "./session.ts";
import { describeSkills } from "./skills.ts";
import { ownName, ownServer, SEARCH_TOOL, toSdkServers } from "./tools.ts";

/** Tells the conversations of this engine from others. The rest of the id is the one of the SDK. */
const ID_PREFIX = "claude-";
/** Part of what Claude Code writes down for a message */
const USER_ENTRY = '"type":"user"';

/** Built-in tools. The model loads rarely used ones and those of MCP servers with the last one. */
const COMMON_TOOLS = ["WebFetch", SEARCH_TOOL];
/** To read long results of MCP tools, which are written to files */
const RESULT_TOOLS = ["Read", "Grep"];
/** permissions.ts decides what they may read and write */
const EXPERT_TOOLS = [...COMMON_TOOLS, ...RESULT_TOOLS, "Glob", "Edit", "Write"];
/** On Windows, Claude Code takes the one that it finds. */
const COMMAND_TOOLS = process.platform === "win32" ? ["Bash", "PowerShell"] : ["Bash"];

const SETTINGS = {
  // Conversations stay until the user deletes them.
  cleanupPeriodDays: 36_500,
  // The app makes the commits and pull requests.
  includeGitInstructions: false,
};

const ENVIRONMENT = {
  // Sums up a conversation at this number of tokens. By itself it would wait much longer.
  CLAUDE_CODE_AUTO_COMPACT_WINDOW: "200000",
  // Knowledge belongs into the folders of the experts.
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  // Each command starts in the folder of the expert. Following a command to another folder would
  // send the long explanation of the sandbox again.
  CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR: "1",
  CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
  CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: "1",
  // Files named with @ in a message would reach the model without permission.
  CLAUDE_CODE_DISABLE_FILE_MENTIONS: "1",
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  // Tools and MCP servers that come with a sign-in, although nobody has set them up here
  CLAUDE_CODE_DISABLE_ARTIFACT: "1",
  ENABLE_CLAUDEAI_MCP_SERVERS: "false",
  // Waits for the MCP servers before the first message.
  MCP_CONNECTION_NONBLOCKING: "0",
};

export function isClaudeChat(id: string): boolean {
  return id.startsWith(ID_PREFIX);
}

/** Runs conversations with the Claude Agent SDK, which starts Claude Code for each of them. */
export class ClaudeEngine implements Engine {
  readonly #config: Config;
  readonly #hooks: EngineHooks;
  readonly #chats: SavedChats;
  readonly #workspace: string;
  /** Where the SDK keeps its own files */
  readonly #directory: string;
  readonly #env: NodeJS.ProcessEnv;
  /** Path of a script */
  readonly #beforeCommands: string;
  #door?: Promise<Door>;
  #hasSandbox?: Promise<boolean>;
  #options?: Promise<ModelOption[]>;

  constructor(config: Config, home: string, hooks: EngineHooks) {
    this.#config = config;
    this.#hooks = hooks;
    this.#directory = claudeDirectory(home);
    this.#chats = new SavedChats(join(this.#directory, "chats"));
    this.#workspace = join(home, "workspace");
    mkdirSync(this.#workspace, { recursive: true });
    this.#beforeCommands = join(this.#directory, "before-commands.sh");
    writeFileSync(this.#beforeCommands, beforeCommands(IN_SANDBOX));
    this.#env = { ...claudeEnv(config, home), ...ENVIRONMENT };
    // A proxy can't reach the door.
    const direct = [this.#env.NO_PROXY ?? this.#env.no_proxy, "127.0.0.1"].filter(Boolean).join(",");
    Object.assign(this.#env, { NO_PROXY: direct, no_proxy: direct });
  }

  async start(): Promise<void> {}

  async stop(): Promise<void> {
    (await this.#door)?.close();
  }

  async models(): Promise<Models> {
    if (!this.#config.claude.enabled) return { options: [], problems: [] };
    this.#options ??= this.#readModels();
    try {
      return { options: await this.#options, problems: [] };
    } catch (error) {
      // The user may sign in before the next attempt.
      this.#options = undefined;
      return { options: [], problems: [toProblem(error)] };
    }
  }

  newId(): string {
    return `${ID_PREFIX}${randomUUID()}`;
  }

  async create(id: string, role: Role, model: string): Promise<Session> {
    const chosen: SavedEvent = { type: "model", model, effort: null };
    this.#chats.add(id, chosen);
    return this.#open(id, role, [chosen]);
  }

  async resume(id: string, role: Role): Promise<Session | undefined> {
    const saved = this.#chats.read(id, (graphId) => this.#hooks.readGraph(id, graphId));
    return saved ? this.#open(id, role, saved) : undefined;
  }

  async chats(): Promise<ChatSummary[]> {
    return this.#chats.list();
  }

  async read(id: string, { graphs } = { graphs: false }): Promise<Message[]> {
    const readGraph = graphs ? (graphId: string) => this.#hooks.readGraph(id, graphId) : undefined;
    return restore(this.#chats.read(id, readGraph) ?? []).messages;
  }

  async delete(id: string): Promise<void> {
    this.#chats.delete(id);
    // The SDK uses the id in the names of all files about a conversation.
    for (const path of pathsIn(this.#directory)) {
      if (basename(path).includes(sdkId(id))) rmSync(path, { recursive: true, force: true });
    }
  }

  async ask({ model, effort, instructions, text, signal }: Prompt): Promise<Answer> {
    if (!this.#config.claude.enabled) throw new UserError("claude-off");
    const sdk = await loadSdk();
    // It may have been given up while the SDK was loaded.
    signal.throwIfAborted();
    const abortController = new AbortController();
    signal.addEventListener("abort", () => abortController.abort(signal.reason));
    const query = sdk.query({
      prompt: text,
      options: {
        ...(await this.#commonOptions("passing")),
        cwd: this.#workspace,
        model: claudeModelId(model)!,
        ...(effort && { effort: effort as Options["effort"] }),
        systemPrompt: instructions,
        tools: [],
        maxTurns: 1,
        persistSession: false,
        abortController,
      },
    });
    const { account } = await query.initializationResult();
    const plan = hasPlan(account);
    const events = new ClaudeEvents({
      tools: new ToolEvents(() => null),
      servers: [],
      logs: new Map(),
      before: [],
    });
    const seen: ChatEvent[] = [];
    for await (const message of query) seen.push(...events.translate(message));
    return toAnswer(seen.map((event) => (event.type === "used" && plan ? { ...event, plan } : event)));
  }

  #open(id: string, role: Role, before: SavedEvent[]): Session {
    const logs = new Map<string, string>();
    const tools = new ToolEvents((graphId) => this.#hooks.readGraph(id, graphId));
    let { workspace } = role;
    return new ClaudeSession({
      id,
      state: restore(before),
      events: new ClaudeEvents({ tools, servers: Object.keys(role.mcpServers), logs, before }),
      start: async (messages, model, effort) => {
        if (!this.#config.claude.enabled) throw new UserError("claude-off");
        const sdk = await loadSdk();
        const own = ownServer(sdk, id, role.tools, (callId, log) => logs.set(callId, log));
        const options = await this.#sessionOptions(id, { ...role, workspace }, () => query.mcpServerStatus());
        const mcpServers = { ...toSdkServers(role.mcpServers), ...own };
        const chosen = { model, ...(effort && { effort: effort as Options["effort"] }) };
        const query = sdk.query({ prompt: messages, options: { ...options, ...chosen, mcpServers } });
        return query;
      },
      save: (event) => {
        if (!isSaved(event)) return;
        // The message with a graph has the id of the call that drew it.
        this.#chats.add(id, event, event.type === "message" ? logs.get(event.message.id) : undefined);
      },
      openFolders: async (folders, query) => {
        if (!workspace || !(await this.#isSandboxed())) return;
        workspace = { ...workspace, opened: [...workspace.opened, ...folders] };
        await query?.applyFlagSettings({ sandbox: sandboxOptions(workspace, role.directory ?? this.#workspace) });
      },
    });
  }

  /** `readServers` asks Claude Code what the MCP servers say about their tools. */
  async #sessionOptions(
    id: string,
    role: Role,
    readServers: () => Promise<McpServerStatus[]>,
  ): Promise<Options> {
    const { directory, workspace, instructions, extraInstructions, tools, mcpServers } = role;
    const cwd = directory ?? this.#workspace;
    const hasServers = Object.keys(mcpServers).length > 0;
    const managerTools = hasServers ? [...COMMON_TOOLS, ...RESULT_TOOLS] : COMMON_TOOLS;
    const free = new Set([SEARCH_TOOL, ...tools.map(({ name }) => ownName(name))]);
    /** The ids of the calls whose command the app has let out of the sandbox */
    const leaving = new Set<string>();
    const sandboxed = workspace !== null && (await this.#isSandboxed());
    const saved = this.#findConversation(sdkId(id));
    const common = await this.#commonOptions(id);

    return {
      cwd,
      ...(saved ? { resume: sdkId(id) } : { sessionId: sdkId(id) }),
      ...common,
      includePartialMessages: true,
      // Otherwise a message could contain commands for Claude Code.
      verbatimPrompts: true,
      systemPrompt: {
        type: "custom",
        prompt: [
          instructions + (directory === null ? "" : describeSkills(directory)),
          extraInstructions,
        ]
          .filter(Boolean)
          .join("\n\n"),
        // Otherwise a saved conversation would go on with the instructions it began with.
        snapshot: false,
      },
      tools: [
        ...(directory === null ? managerTools : EXPERT_TOOLS),
        ...(workspace ? COMMAND_TOOLS : []),
      ],
      ...(workspace && { additionalDirectories: [workspace.directory] }),
      ...(sandboxed && {
        sandbox: sandboxOptions(workspace, cwd),
        env: {
          ...common.env,
          CLAUDE_ENV_FILE: this.#beforeCommands,
          // Holds the output of commands. On macOS, many programs fail if the sandbox hides it.
          CLAUDE_CODE_TMPDIR: join(workspace.directory, ".tmp"),
        },
      }),
      permissionMode: "default",
      hooks: {
        ...(workspace && commandHooks(sandboxed, (run) => this.#hooks.afterCommand(id, run))),
        ...(workspace && endingHook(() => this.#hooks.ending(id))),
        // Without this, Claude Code would allow some calls by itself, such as reading in `cwd`.
        PreToolUse: [
          {
            hooks: [
              async (input, callId) => {
                const updatedInput = outside(input, (command) => this.#hooks.leaves(id, command));
                if (updatedInput) leaving.add(callId!);
                const isFree = updatedInput || ("tool_name" in input && free.has(input.tool_name));
                const permissionDecision = isFree ? "allow" : "ask";
                return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision, updatedInput } };
              },
            ],
          },
        ],
      },
      canUseTool: async (tool, given, { mcpServer, signal, toolUseID }) => {
        // Claude Code asks about a command outside of the sandbox even if the hook above allows it.
        if (leaving.delete(toolUseID)) return { behavior: "allow", updatedInput: given };
        const input = withFullPaths(tool, given, cwd);
        const action = mcpServer
          ? toToolAction(tool, input, mcpServer.name, await readServers())
          : toAction(tool, input, sandboxed);
        const isResult = action.kind === "read" && this.#isResult(id, action.path);
        const verdict = isResult ? { allowed: true as const } : await this.#hooks.review(id, action, signal);
        return verdict.allowed
          ? { behavior: "allow", updatedInput: input }
          : { behavior: "deny", message: verdict.reason };
      },
    };
  }

  #isSandboxed(): Promise<boolean> {
    return (this.#hasSandbox ??= hasSandbox());
  }

  async #commonOptions(id: string): Promise<Options> {
    const door = await (this.#door ??= Door.open(this.#hooks.hide, this.#config.claude.baseUrl));
    return {
      env: { ...this.#env, ANTHROPIC_BASE_URL: door.addressFor(id) },
      // Uses nothing from the Claude Code of the user or from files in the folder of an expert.
      settingSources: [],
      strictMcpConfig: true,
      settings: SETTINGS,
    };
  }

  /** Whether Claude Code can go on with a conversation */
  #findConversation(id: string): boolean {
    const [file] = globSync(join("projects", "*", `${id}.jsonl`), { cwd: this.#sdkDirectory });
    if (file === undefined) return false;
    const path = join(this.#sdkDirectory, file);
    if (readFileSync(path, "utf8").includes(USER_ENTRY)) return true;
    // The app was closed before Claude Code had written down the first message. It would neither
    // resume this conversation nor begin another one with the same id.
    rmSync(path);
    return false;
  }

  get #sdkDirectory(): string {
    return this.#env.CLAUDE_CONFIG_DIR!;
  }

  /** Whether a file is a long result that a tool gave in this conversation */
  #isResult(id: string, path: string): boolean {
    const projects = join(this.#sdkDirectory, "projects");
    const [project = ""] = relative(projects, path).split(sep);
    return isInside(path, join(projects, project, sdkId(id), "tool-results"));
  }

  /** Asks Claude Code without sending anything to a model. */
  async #readModels(): Promise<ModelOption[]> {
    const { apiKeyEnv } = this.#config.claude;
    if (apiKeyEnv && !this.#env.ANTHROPIC_API_KEY) throw new UserError("claude-key-missing", apiKeyEnv);
    const { query } = await loadSdk();
    const common = await this.#commonOptions("models");
    const nothing = new Promise<never>(() => {});
    const prompt = (async function* (): AsyncGenerator<SDKUserMessage> {
      yield await nothing;
    })();
    const process = query({ prompt, options: { ...common, cwd: this.#workspace, tools: [] } });
    try {
      const { account, models } = await process.initializationResult();
      if (!isSignedIn(account)) throw new UserError("claude-needs-sign-in");
      return modelOptions(models);
    } catch (error) {
      if (error instanceof UserError) throw error;
      throw new UserError("claude-failed", (error as Error).message);
    } finally {
      await process.return();
    }
  }
}

/** Only now, because it is large, and because desktop/pack.ts leaves it out. */
function loadSdk() {
  return import("@anthropic-ai/claude-agent-sdk").catch(() => {
    throw new UserError("claude-not-included");
  });
}

function sdkId(id: string): string {
  return id.slice(ID_PREFIX.length);
}

/** The model that Claude Code recommends comes first. */
export function modelOptions(models: ModelInfo[]): ModelOption[] {
  const recommended = models.find(({ value }) => value === "default")?.resolvedModel;
  return models
    .filter(({ value }) => value !== "default")
    .sort((a, b) => Number(b.resolvedModel === recommended) - Number(a.resolvedModel === recommended))
    .map(({ value, displayName, supportedEffortLevels = [] }) => ({
      id: `${CLAUDE}/${value}`,
      name: displayName,
      provider: CLAUDE,
      efforts: efforts.filter((effort: Effort) => (supportedEffortLevels as Effort[]).includes(effort)),
    }));
}
