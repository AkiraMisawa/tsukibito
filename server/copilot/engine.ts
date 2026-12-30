import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  CopilotClient,
  RuntimeConnection,
  type CopilotSession,
  type PermissionRequest,
  type PermissionRequestResult,
  type ResumeSessionOptions,
  type SessionEvent,
  type SessionMetadata,
} from "@microsoft/copilot-sdk";
import type { ChatEvent, ChatSummary, Message, ModelOption, Models } from "../../shared/chat.ts";
import { azureModelId, providerOf } from "../../shared/models.ts";
import { titleOf, toMessage } from "../appMessages.ts";
import { copilotDirectory, copilotEnv, type Config } from "../config.ts";
import { toAnswer, type Answer, type Engine, type EngineHooks, type Prompt, type Role, type Session } from "../engine.ts";
import { toProblem, UserError } from "../errors.ts";
import { limitTo } from "../limit.ts";
import { isInside, type Verdict } from "../permissions.ts";
import type { Workspace } from "../sandbox.ts";
import { CopilotAccounts } from "./accounts.ts";
import { commandHooks } from "./commands.ts";
import { Door } from "./door.ts";
import { eventTranslator, restoreChat } from "./events.ts";
import { withKeychain } from "./keychain.ts";
import { azureModels, azureOptions, copilotOptions } from "./models.ts";
import { makeFolderFor } from "./newFolder.ts";
import { PendingPermissions } from "./pendingPermissions.ts";
import { isPartOfCommand, isShell, leavesSandbox, toAction } from "./permissions.ts";
import { filtersSites, hasSandbox, OUTSIDE, sandboxConfig, shellOptions } from "./sandbox.ts";
import { openSession } from "./session.ts";
import { stopClient } from "./stopClient.ts";
import { systemMessage } from "./systemMessage.ts";
import { toSdkTool } from "./tools.ts";

/**
 * Descriptions of tools are sent every time. So the model loads those of MCP servers, and our own
 * that are rarely needed, through tool_search_tool.
 */
const COMMON_TOOLS = ["builtin:web_fetch", "builtin:tool_search_tool", "mcp:*", "custom:*"];
/**
 * To read long results of MCP tools, which are written to files. Some models, such as gpt-5.5, get
 * `rg` in place of `grep`.
 */
const RESULT_TOOLS = ["view", "grep", "rg"].map((name) => `builtin:${name}`);
/** permissions.ts decides what they may read and write. The same models get `apply_patch` to write. */
const EXPERT_TOOLS = [
  ...COMMON_TOOLS,
  ...RESULT_TOOLS,
  ...["skill", "glob", "create", "edit", "apply_patch"].map((name) => `builtin:${name}`),
];
/** Long commands go on in the background, where the model reads and stops them. */
const COMMAND_TOOLS = ["", "read_", "stop_"].flatMap((action) =>
  ["bash", "powershell"].map((shell) => `builtin:${action}${shell}`),
);
/** The SDK adds this server for whoever is signed in to GitHub, although nobody has set it up. */
const UNWANTED_SERVERS = ["github-mcp-server"];
/** Conversations are summarized in the background once they fill this share of the context */
const SUMMARIZE_AT = 0.5;
/** How many conversations are read at once. The SDK refuses more than 8. */
const MOST_READERS = 4;
/** Characters. The SDK also keeps so many of a first message. */
const TITLE_LENGTH = 500;
/** How the id of a conversation begins that is only there for one question of the app */
const PASSING = "passing-";
const MESSAGES = new Set<string>(["user.message", "assistant.message"]);

/** Runs conversations with the Copilot SDK, which also talks to Azure OpenAI. */
export class CopilotEngine implements Engine {
  readonly accounts: CopilotAccounts;
  readonly #client: CopilotClient;
  readonly #config: Config;
  readonly #hooks: EngineHooks;
  readonly #commonConfig: ResumeSessionOptions;
  readonly #workspace: string;
  readonly #results: string;
  /** Scripts that commands start with. They can read this folder */
  readonly #scripts: string;
  readonly #shell: ReturnType<typeof shellOptions>;
  readonly #limit = limitTo(MOST_READERS);
  #hasSandbox?: Promise<boolean>;
  #filtersSites?: Promise<boolean>;
  /** What the user said to a command outside of a sandbox. The SDK can ask twice about one. */
  readonly #answers = new Map<string, Promise<Verdict>>();
  /** Whether the tools in use only read, by the id of the call */
  readonly #readOnly = new Map<string, PromiseWithResolvers<boolean>>();
  readonly #pending = new PendingPermissions();
  /** The time of the last message in each conversation, as long as its file hasn't changed */
  readonly #lastMessages = new Map<string, { changedAt: string; at: string }>();
  /** What the user has said first in the conversations in which the app has put something before it */
  readonly #titles = new Map<string, string>();

  /** `onSignedIn` is called when a new account can be used, which takes a new engine. */
  constructor(config: Config, home: string, hooks: EngineHooks, onSignedIn: () => void) {
    this.#config = config;
    this.#hooks = hooks;
    const workspace = (this.#workspace = join(home, "workspace"));
    mkdirSync(workspace, { recursive: true });
    // Long results of tools go here, and the model reads them in parts.
    this.#results = join(home, "results");
    rmSync(this.#results, { recursive: true, force: true });
    mkdirSync(this.#results);
    this.#scripts = join(home, "before-commands");
    this.#shell = shellOptions(this.#scripts);
    this.#commonConfig = {
      inference: azureModels(config),
      clientName: "tsukibito",
      events: { streaming: true },
      mcp: { disabledServers: UNWANTED_SERVERS },
      tools: {
        search: { enabled: true, deferThreshold: 0 },
        largeOutput: { outputDirectory: this.#results },
      },
      state: { infiniteSessions: { backgroundCompactionThreshold: SUMMARIZE_AT } },
      permissions: { onRequest: (request, { sessionId }) => this.#decide(sessionId, request) },
      workingDirectory: workspace,
    };
    const client = new CopilotClient({
      // Turns off all the tools and settings the SDK would load by itself. We add what we need.
      mode: "empty",
      // In a process of its own, so that whatever happens there leaves the app alone.
      runtime: RuntimeConnection.forSpawnedStdio({
        baseDirectory: copilotDirectory(home),
        workingDirectory: workspace,
        env: { ...copilotEnv(config, home), [OUTSIDE]: "yes" },
      }),
      models: { requestHandler: new Door(hooks.hide) },
    });
    this.#client = withKeychain(client);
    this.accounts = new CopilotAccounts(this.#client, config.copilot.host, onSignedIn);
  }

  async start(): Promise<void> {
    await this.#client.start();
  }

  async stop(): Promise<void> {
    await stopClient(this.#client);
  }

  async models(): Promise<Models> {
    // One supplier can fail, for example because of a company policy. Keep the other one.
    const results = await Promise.allSettled([
      (async () => azureOptions(this.#config))(),
      this.#copilotModels(),
    ]);
    return {
      options: results.flatMap((result) => (result.status === "fulfilled" ? result.value : [])),
      problems: results.flatMap((result) =>
        result.status === "rejected" ? toProblem(result.reason) : [],
      ),
    };
  }

  newId(): string {
    return randomUUID();
  }

  async create(sessionId: string, role: Role, model: string): Promise<Session> {
    const config = await this.#sessionConfig(sessionId, role);
    return this.#open(await this.#client.createSession({ ...config, sessionId, model }), role);
  }

  async resume(id: string, role: Role): Promise<Session | undefined> {
    if (!(await this.#client.getSessionMetadata(id))) return undefined;
    return this.#open(await this.#client.resumeSession(id, await this.#sessionConfig(id, role)), role);
  }

  async chats(): Promise<ChatSummary[]> {
    const sessions = await this.#client.listSessions();
    return Promise.all(
      sessions
        .filter(({ sessionId, summary }) => summary && !sessionId.startsWith(PASSING))
        .map(async (session) => ({
          id: session.sessionId,
          title: await this.#limit(() => this.#titleOf(session)),
          updatedAt: await this.#limit(() => this.#lastMessageAt(session)),
          startedAt: session.startTime.toISOString(),
        })),
    );
  }

  async read(id: string, { graphs } = { graphs: false }): Promise<Message[]> {
    const events = await this.#limit(() => this.#savedEvents(id));
    const readGraph = (graphId: string) => (graphs ? this.#hooks.readGraph(id, graphId) : null);
    return restoreChat(events, eventTranslator(readGraph)).messages;
  }

  async delete(id: string): Promise<void> {
    // There is nothing to delete before the first message.
    if (await this.#client.getSessionMetadata(id)) await this.#client.deleteSession(id);
  }

  async ask({ model, effort, instructions, text, signal }: Prompt): Promise<Answer> {
    await this.#checkModel(model);
    const common = this.#commonConfig;
    const session = await this.#client.createSession({
      ...common,
      ...{ sessionId: `${PASSING}${randomUUID()}`, model },
      inference: { ...common.inference, reasoningEffort: effort ?? undefined },
      // Without tools, it needs none of the instructions of the SDK.
      systemMessage: { mode: "replace", content: instructions },
      tools: { ...common.tools, availableTools: [] },
    });
    const events: ChatEvent[] = [];
    // The event that names the model has already gone by.
    const translate = eventTranslator(() => null, providerOf(model) === "copilot");
    try {
      // It may have been given up while the session began.
      signal.throwIfAborted();
      await new Promise<void>((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
        session.on((event) => {
          events.push(...translate(event));
          if (event.type === "session.idle") resolve();
        });
        session.send({ prompt: text }).catch(reject);
      });
    } finally {
      await session.disconnect();
      await this.#client.deleteSession(session.sessionId);
    }
    return toAnswer(events);
  }

  async #open(session: CopilotSession, { workspace }: Role): Promise<Session> {
    if (workspace && (await this.#isSandboxed())) await session.rpc.options.update({ tools: { shell: this.#shell } });
    session.on("tool.execution_start", ({ data: { toolCallId, readOnly = false } }) =>
      this.#isReadOnly(toolCallId).resolve(readOnly),
    );
    session.on("skill.invoked", ({ data }) => this.#hooks.noteRead(session.sessionId, data.path));
    session.on("tool.execution_complete", ({ data }) => void this.#readOnly.delete(data.toolCallId));
    return openSession(session, {
      readGraph: (graphId) => this.#hooks.readGraph(session.sessionId, graphId),
      checkModel: (model) => this.#checkModel(model),
      onGivenUp: (callId) => this.#pending.giveUp(session.sessionId, callId),
      openFolders: async (folders) => {
        if (!workspace || !(await this.#isSandboxed())) return;
        workspace = { ...workspace, opened: [...workspace.opened, ...folders] };
        await session.rpc.options.update({ permissions: { sandbox: await this.#sandboxFor(workspace) } });
      },
      siteAccess: async () => ((await this.#canFilterSites()) ? "opened" : null),
      openSite: async (site) => {
        if (!workspace || !(await this.#canFilterSites())) return;
        workspace = { ...workspace, sites: [...workspace.sites, site] };
        await session.rpc.options.update({ permissions: { sandbox: await this.#sandboxFor(workspace) } });
      },
    });
  }

  #isSandboxed(): Promise<boolean> {
    return (this.#hasSandbox ??= hasSandbox(this.#client));
  }

  #canFilterSites(): Promise<boolean> {
    return (this.#filtersSites ??= filtersSites(this.#client));
  }

  /** Every command would fail with sites that the sandbox can't tell apart. */
  async #sandboxFor(workspace: Workspace) {
    const sites = (await this.#canFilterSites()) ? workspace.sites : [];
    return sandboxConfig({ ...workspace, readable: [...workspace.readable, this.#scripts], sites });
  }

  #isReadOnly(callId: string): PromiseWithResolvers<boolean> {
    const known = this.#readOnly.get(callId) ?? Promise.withResolvers<boolean>();
    this.#readOnly.set(callId, known);
    return known;
  }

  async #sessionConfig(id: string, role: Role): Promise<ResumeSessionOptions> {
    const { directory, workspace, instructions, extraInstructions, tools, mcpServers } = role;
    const hasServers = Object.keys(mcpServers).length > 0;
    const availableTools =
      directory === null
        ? [...COMMON_TOOLS, ...(hasServers ? RESULT_TOOLS : [])]
        : [...EXPERT_TOOLS, ...(workspace ? COMMAND_TOOLS : [])];
    const sandboxed = workspace !== null && (await this.#isSandboxed());
    const known = new Set([
      ...availableTools.map((name) => name.replace("builtin:", "")),
      ...tools.map(({ name }) => name),
    ]);
    const common = this.#commonConfig;
    const { begin, onPostToolUse } = commandHooks((run) => this.#hooks.afterCommand(id, run));
    const config: ResumeSessionOptions = {
      ...common,
      systemMessage: systemMessage(instructions, extraInstructions),
      tools: { ...common.tools, definitions: tools.map(toSdkTool), availableTools },
      mcp: { ...common.mcp, servers: mcpServers },
      hooks: {
        handlers: {
          onPreToolUse: ({ toolName, toolArgs, toolCallId }) => {
            if (toolName === "create") makeFolderFor(toolArgs, role);
            if (isShell(toolName) && this.#hooks.leaves(id, (toolArgs as { command: string }).command)) {
              // The SDK still asks because the command leaves the sandbox.
              this.#answers.set(toolCallId!, Promise.resolve({ allowed: true }));
              return { permissionDecision: "allow", modifiedArgs: { ...(toolArgs as object), dangerouslyDisableSandbox: true } };
            }
            if (known.has(toolName) && !leavesSandbox(toolName, toolArgs, sandboxed)) {
              if (isShell(toolName)) begin(toolCallId);
              return;
            }
            // Otherwise the SDK would run what only reads without a question: a tool whose MCP server says
            // that, and commands that it knows, such as "cat" with any file of the user.
            const permissionDecisionReason = "The app decides about this.";
            return { permissionDecision: "ask", permissionDecisionReason };
          },
          onPostToolUse,
          onAgentStop: async ({ stopHookActive }) => {
            const reason = workspace && !stopHookActive ? await this.#hooks.ending(id) : null;
            return reason === null ? undefined : { decision: "block", reason };
          },
        },
      },
    };
    if (directory === null) return config;
    return {
      ...config,
      ...(workspace && sandboxed && {
        permissions: { ...common.permissions, sandbox: await this.#sandboxFor(workspace) },
      }),
      skills: { enabled: true, directories: [join(directory, "skills")] },
      workingDirectory: directory,
    };
  }

  async #decide(id: string, request: PermissionRequest): Promise<PermissionRequestResult> {
    if (isPartOfCommand(request)) return { kind: "approve-once" };
    return this.#pending.ask(id, request, async (givenUp) => {
      const sandboxed = await this.#isSandboxed();
      // The SDK says it when a call begins, which it reports apart from its question.
      const readOnly = request.kind === "hook" && (await this.#isReadOnly(request.toolCallId!).promise);
      const action = toAction(request, sandboxed, Object.keys(this.#config.mcpServers), readOnly);
      if (action.kind === "read" && isInside(resolve(this.#workspace, action.path), this.#results)) {
        return { allowed: true };
      }
      const review = () => this.#hooks.review(id, action, givenUp);
      if (action.kind !== "command" || action.sandboxed) return review();
      return this.#reviewOnce(request.toolCallId!, async () => {
        // The model has no way to ask for that itself.
        const again = sandboxed ? await this.#hooks.stopped(id, action.command) : null;
        return again === null ? review() : { allowed: false, reason: again };
      });
    });
  }

  #reviewOnce(callId: string, review: () => Promise<Verdict>): Promise<Verdict> {
    const answer = this.#answers.get(callId) ?? review();
    this.#answers.set(callId, answer);
    return answer;
  }

  async #copilotModels(): Promise<ModelOption[]> {
    if (!(await this.#isSignedIn())) return [];
    try {
      return copilotOptions(await this.#client.listModels());
    } catch (error) {
      throw new UserError("copilot-failed", (error as Error).message);
    }
  }

  /** Throws the reason if the model can't be used. */
  async #checkModel(model: string | null): Promise<void> {
    if (azureModelId(model ?? "") === null && !(await this.#isSignedIn())) {
      throw new UserError("copilot-failed", "Not signed in to GitHub");
    }
  }

  /** Copilot falls back to the sign-in of the GitHub CLI, which is meant for something else. */
  async #isSignedIn(): Promise<boolean> {
    const { isAuthenticated, authType } = await this.#client.getAuthStatus();
    return isAuthenticated && authType !== "gh-cli";
  }

  /** The SDK only tells when the file changed, which also happens when a conversation is closed. */
  /** The SDK takes the beginning of the first message, which can be something that the app has written. */
  async #titleOf({ sessionId, summary = "" }: SessionMetadata): Promise<string> {
    if (!summary.startsWith("<")) return titleOf(summary);
    const known = this.#titles.get(sessionId);
    if (known !== undefined) return known;

    for await (const events of this.#savedPages(sessionId)) {
      const messages = events.flatMap((event) => (event.type === "user.message" ? toMessage("", event.data.content) : []));
      const title = messages.map(({ text, files = [] }) => text || files.join(", ")).find(Boolean)?.slice(0, TITLE_LENGTH);
      if (title === undefined) continue;
      this.#titles.set(sessionId, title);
      return title;
    }
    return titleOf(summary);
  }

  async #lastMessageAt({ sessionId, modifiedTime }: SessionMetadata): Promise<string> {
    const changedAt = modifiedTime.toISOString();
    const known = this.#lastMessages.get(sessionId);
    if (known?.changedAt === changedAt) return known.at;

    let at: string | undefined;
    let cursor: string | undefined;
    do {
      const page = await this.#client.rpc.sessions.readPersistedEvents({
        sessionId,
        ...(cursor ? { cursor } : { direction: "backward" }),
      });
      at = page.events.findLast(({ type }) => MESSAGES.has(type))?.timestamp;
      cursor = page.hasMore ? page.cursor : undefined;
    } while (!at && cursor);
    this.#lastMessages.set(sessionId, { changedAt, at: at ?? changedAt });
    return at ?? changedAt;
  }

  async #savedEvents(sessionId: string): Promise<SessionEvent[]> {
    const events: SessionEvent[] = [];
    for await (const page of this.#savedPages(sessionId)) events.push(...page);
    return events;
  }

  async *#savedPages(sessionId: string): AsyncGenerator<SessionEvent[]> {
    let cursor: string | undefined;
    do {
      const page = await this.#client.rpc.sessions.readPersistedEvents({ sessionId, cursor });
      yield page.events;
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  }
}
