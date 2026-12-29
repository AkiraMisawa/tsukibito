import { randomUUID } from "node:crypto";
import { PassThrough } from "node:stream";
import type { Query, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { ChatEvent, ChatState } from "../../shared/chat.ts";
import type { Effort } from "../../shared/effort.ts";
import { claudeModelId } from "../../shared/models.ts";
import { toMessage } from "../appMessages.ts";
import type { Attachment } from "../attachments.ts";
import type { Session } from "../engine.ts";
import { UserError } from "../errors.ts";
import { serverProblem } from "../mcp.ts";
import { hasPlan } from "./account.ts";
import type { ClaudeEvents } from "./events.ts";

/**
 * Claude Code tries to sign in to a server that asks for it. If that isn't possible, it reports only
 * this step.
 */
const SIGN_IN_STEP = /Dynamic Client Registration/i;

type Content = SDKUserMessage["message"]["content"];

type Options = {
  id: string;
  state: ChatState;
  events: ClaudeEvents;
  /** Starts Claude Code, which goes on with the conversation and answers the messages. */
  start: (messages: AsyncIterable<SDKUserMessage>, model: string, effort: Effort | null) => Promise<Query>;
  save: (event: ChatEvent) => void;
  /** Without a process, it is enough for the next one. */
  openFolders: (folders: string[], query: Query | undefined) => Promise<void>;
};

/** A conversation with Claude. Its process starts with the first message, because it takes memory. */
export class ClaudeSession implements Session {
  readonly id: string;
  readonly state: ChatState;
  readonly #options: Options;
  readonly #listeners = new Set<(event: ChatEvent) => void>();
  #model: string;
  #effort: Effort | null;
  #process?: { query: Query; messages: PassThrough; ended: Promise<void> };
  #replying = false;
  #stopping = false;

  constructor(options: Options) {
    this.id = options.id;
    this.state = options.state;
    this.#options = options;
    this.#model = options.state.model!;
    this.#effort = options.state.effort;
  }

  on(listener: (event: ChatEvent) => void): void {
    this.#listeners.add(listener);
  }

  async switchTo(model: string, effort: Effort | null): Promise<void> {
    if (this.#process) {
      const { query } = this.#process;
      if (model !== this.#model) await query.setModel(nameOf(model));
      // null goes back to the default of the model.
      await query.applyFlagSettings({ effortLevel: effort as never });
    }
    this.#model = model;
    this.#effort = effort;
    this.#publish({ type: "model", model, effort });
  }

  async send(text: string, attachments: Attachment[]): Promise<void> {
    this.#replying = true;
    this.#stopping = false;
    try {
      this.#process ??= await this.#start();
    } catch (error) {
      this.#replying = false;
      throw error;
    }
    const message = toMessage(randomUUID(), text, attachments.map(({ name }) => name));
    this.#publish({ type: "message", message });
    this.#process.messages.write({
      type: "user",
      parent_tool_use_id: null,
      message: { role: "user", content: toContent(text, attachments) },
    } satisfies SDKUserMessage);
  }

  openFolders(folders: string[]): Promise<void> {
    return this.#options.openFolders(folders, this.#process?.query);
  }

  async siteAccess(): Promise<"asked"> {
    return "asked";
  }

  async openSite(): Promise<void> {}

  async stop(): Promise<void> {
    if (!this.#replying) return;
    // Until the reply has begun, there is nothing to interrupt. `#follow` does it then.
    this.#stopping = true;
    await this.#process?.query.interrupt();
  }

  async close(): Promise<void> {
    // Unlike close(), this waits until Claude Code has saved everything and is gone.
    await this.#process?.query.return();
    await this.#process?.ended;
  }

  async #start() {
    const messages = new PassThrough({ objectMode: true });
    const query = await this.#options.start(messages, nameOf(this.#model), this.#effort);
    return { query, messages, ended: this.#follow(query) };
  }

  async #follow(query: Query): Promise<void> {
    try {
      const { account } = await query.initializationResult();
      const plan = hasPlan(account);
      for await (const message of query) {
        if (message.type === "system" && message.subtype === "init") {
          if (this.#stopping) await query.interrupt();
          await this.#checkServers(query, message);
        }
        for (const event of this.#options.events.translate(message)) {
          this.#publish(event.type === "used" && plan ? { ...event, plan } : event);
        }
      }
    } catch (error) {
      if (this.#replying) this.#publish({ type: "failed", error: (error as Error).message });
    }
    // The next message starts it again.
    this.#process = undefined;
    if (this.#replying) this.#publish({ type: "finished" });
  }

  async #checkServers(query: Query, { mcp_servers }: Extract<SDKMessage, { subtype: "init" }>) {
    const broken = mcp_servers.some(({ status }) => serverProblem(status));
    const servers: { name: string; status: string; error?: string }[] = broken
      ? await query.mcpServerStatus()
      : mcp_servers;
    for (const { name, status, error } of servers) {
      const needsSignIn = status === "failed" && error && SIGN_IN_STEP.test(error);
      const problem = serverProblem(needsSignIn ? "needs-auth" : status, error);
      this.#publish({ type: "server", name, problem });
    }
  }

  #publish(event: ChatEvent): void {
    if (event.type === "finished") this.#replying = false;
    this.#options.save(event);
    for (const listener of this.#listeners) listener(event);
  }
}

function nameOf(model: string): string {
  const name = claudeModelId(model);
  if (name === null) throw new UserError("engine-fixed");
  return name;
}

function toContent(text: string, attachments: Attachment[]): Content {
  const files = attachments.map(({ name: title, mimeType, data }) => {
    if (mimeType.startsWith("image/")) {
      const source = { type: "base64", media_type: mimeType as "image/png", data } as const;
      return { type: "image", source } as const;
    }
    const source =
      mimeType === "application/pdf"
        ? ({ type: "base64", media_type: mimeType, data } as const)
        : ({ type: "text", media_type: "text/plain", data: decode(data) } as const);
    return { type: "document", source, title } as const;
  });
  // Claude Code tells the model the date only.
  const time = `<current_datetime>${new Date().toISOString()}</current_datetime>`;
  return [...files, { type: "text", text: `${time}\n\n${text}`.trimEnd() }];
}

function decode(base64: string): string {
  return Buffer.from(base64, "base64").toString();
}
