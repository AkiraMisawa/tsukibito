import type { ModelUsage, SDKMessage, SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";
import { addUsage, emptyChat, type ChatEvent, type Usage } from "../../shared/chat.ts";
import { UserError } from "../errors.ts";
import type { ToolEvents } from "../toolEvents.ts";
import type { SavedEvent } from "./savedChats.ts";
import { identify } from "./tools.ts";

type StreamEvent = Extract<SDKMessage, { type: "stream_event" }>["event"];
type AssistantMessage = Extract<SDKMessage, { type: "assistant" }>;
type ModelMessage = AssistantMessage["message"];

type Options = {
  tools: ToolEvents;
  /** The MCP servers of the conversation */
  servers: string[];
  /** What tools of ours saved with the conversation, by the id of the call */
  logs: Map<string, string>;
  /** What happened before the conversation was opened */
  before: SavedEvent[];
};

/** Turns what Claude Code reports about one conversation into events of the app. */
export class ClaudeEvents {
  readonly #options: Options;
  /** What was reported as used so far, by model */
  readonly #used = new Map<string, Usage>();
  /** The reply being written, as the start of its stream describes it */
  #current?: ModelMessage;
  /** The finished parts of the texts in it */
  #texts: string[] = [];
  #failure: AssistantMessage["error"];
  /** When the usage limit of the plan is over, in seconds. Set once it has refused a request */
  #resetsAt?: number;

  constructor(options: Options) {
    this.#options = options;
    for (const event of options.before) if (event.type === "used") this.#count(event.usage);
  }

  translate(message: SDKMessage): ChatEvent[] {
    switch (message.type) {
      case "stream_event":
        return this.#stream(message.event);
      case "assistant":
        return this.#reply(message);
      case "user": {
        const { content } = message.message;
        if (typeof content === "string") return [];
        return content.flatMap((block) => {
          if (block.type !== "tool_result") return [];
          const { tools, logs } = this.#options;
          return tools.finished(block.tool_use_id, logs.get(block.tool_use_id));
        });
      }
      case "rate_limit_event": {
        const { status, resetsAt } = message.rate_limit_info;
        this.#resetsAt = status === "rejected" ? resetsAt : undefined;
        return [];
      }
      case "result":
        return this.#result(message);
      default:
        return [];
    }
  }

  #stream(event: StreamEvent): ChatEvent[] {
    if (event.type === "message_start") {
      this.#current = event.message;
      this.#texts = [];
      return [];
    }
    if (!this.#current) return [];
    const { id, model, usage } = this.#current;
    if (event.type === "content_block_start") {
      const isNext = event.content_block.type === "text" && this.#texts.length > 0;
      return isNext ? [{ type: "delta", id, text: "\n\n" }] : [];
    }
    if (event.type === "content_block_delta") {
      return event.delta.type === "text_delta" ? [{ type: "delta", id, text: event.delta.text }] : [];
    }
    if (event.type !== "message_delta") return [];
    // The last numbers of a reply. The event at its start already has most of them.
    const count = (name: keyof typeof event.usage & keyof typeof usage) =>
      Number(event.usage[name] ?? usage[name] ?? 0);
    const cached = count("cache_read_input_tokens");
    return this.#report({
      ...emptyChat.usage,
      input: count("input_tokens") + count("cache_creation_input_tokens") + cached,
      cached,
      output: count("output_tokens"),
      models: [shortName(model)],
    });
  }

  /** A reply arrives in one message for each of its parts. */
  #reply({ message, error }: AssistantMessage): ChatEvent[] {
    if (error) {
      // The text is the reason, which the result repeats.
      this.#failure = error;
      return [];
    }
    if (message.id !== this.#current?.id) this.#texts = [];
    return message.content.flatMap((block): ChatEvent[] => {
      if (block.type === "tool_use") {
        const { id, name, input } = block;
        return this.#options.tools.started({ id, ...identify(name, this.#options.servers), input });
      }
      if (block.type !== "text" || !block.text) return [];
      this.#texts.push(block.text);
      const text = this.#texts.join("\n\n");
      return [{ type: "message", message: { id: message.id, role: "assistant", text } }];
    });
  }

  #result(result: SDKResultMessage): ChatEvent[] {
    const events = Object.entries(result.modelUsage).flatMap(([model, usage]) =>
      this.#report(this.#unreported(shortName(model), usage)),
    );
    const stopped = result.terminal_reason?.startsWith("aborted_");
    if (result.is_error && !stopped) {
      const until = this.#resetsAt && new Date(this.#resetsAt * 1000).toISOString();
      const limit = this.#failure === "rate_limit" ? { limit: { ...(until && { until }) } } : {};
      // A connection that can't be made or is lost counts as a mistake of the server, too.
      const isOutage = this.#failure === "server_error" || this.#failure === "overloaded";
      events.push({ type: "failed", error: this.#reason(result), ...limit, ...(isOutage && { outage: true }) });
    }
    this.#failure = undefined;
    return [...events, { type: "finished" }];
  }

  #reason(result: SDKResultMessage): string {
    // The text of the SDK names a command that the app doesn't have.
    if (this.#failure === "authentication_failed") {
      return new UserError("claude-needs-sign-in").message;
    }
    return result.subtype === "success" ? result.result : result.errors.join("\n");
  }

  /**
   * What the total has on top of the replies: the cost, and calls that the SDK made by itself, for
   * example to sum up a web page. The total is of the whole conversation, also after a restart.
   */
  #unreported(model: string, total: ModelUsage): Usage {
    const { input, cached, output, dollars = 0 } = this.#used.get(model) ?? emptyChat.usage;
    const { inputTokens, cacheReadInputTokens, cacheCreationInputTokens, outputTokens } = total;
    const missing = (all: number, reported: number) => Math.max(0, all - reported);
    return {
      input: missing(inputTokens + cacheReadInputTokens + cacheCreationInputTokens, input),
      cached: missing(cacheReadInputTokens, cached),
      output: missing(outputTokens, output),
      credits: 0,
      dollars: missing(total.costUSD, dollars),
      models: [model],
    };
  }

  #report(usage: Usage): ChatEvent[] {
    if (!usage.input && !usage.output && !usage.dollars) return [];
    this.#count(usage);
    return [{ type: "used", usage }];
  }

  #count(usage: Usage): void {
    const [model = ""] = usage.models;
    this.#used.set(model, addUsage(this.#used.get(model) ?? emptyChat.usage, usage));
  }
}

/** Drops the date and the size of the context, which only some places add to the name of a model. */
function shortName(model: string): string {
  return model.replace(/\[\w+\]$/, "").replace(/-\d{8}$/, "");
}
