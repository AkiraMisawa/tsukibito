import type { CopilotSession, SessionEvent, UserMessageEvent } from "@github/copilot-sdk";
import {
  addUsage,
  applyChatEvent,
  emptyChat,
  type ChatEvent,
  type ChatState,
  type Usage,
} from "../shared/chat.ts";
import type { Effort } from "../shared/effort.ts";
import type { Graph } from "../shared/graph.ts";
import type { Problem } from "../shared/problems.ts";
import type { GraphData } from "./graphStore.ts";

/** AI credits arrive in billionths. */
const NANO = 1e9;

/** Translates an SDK event. Events the UI has no use for become an empty list. */
export type EventTranslator = (event: SessionEvent) => ChatEvent[];

/**
 * Returns a translator for the events of one conversation, which it has to get in their order.
 * `readGraph` returns the data that draw_graph saved.
 */
export function eventTranslator(readGraph: (id: string) => GraphData | null): EventTranslator {
  /** What the running calls of draw_graph asked for. The events of results don't name the tool */
  const graphs = new Map<string, Omit<Graph, "csv"> & { title: string }>();

  return (event) => {
    if (event.type === "tool.execution_start") {
      const { toolName, toolCallId, mcpServerName, mcpToolName } = event.data;
      const activity: ChatEvent = {
        type: "activity",
        activity: { tool: mcpToolName ?? toolName, server: mcpServerName },
      };
      if (toolName === "draw_graph") graphs.set(toolCallId, event.data.arguments as never);
      if (toolName !== "ask_expert") return [activity];

      const { title = "", request } = event.data.arguments as { title?: string; request?: string };
      const message = { id: toolCallId, role: "request" as const, text: title, requestId: request };
      return [{ type: "message", message }, activity];
    }
    if (event.type === "tool.execution_complete") {
      const { toolCallId, result } = event.data;
      const asked = graphs.get(toolCallId);
      const done: ChatEvent = { type: "activity", activity: null };
      graphs.delete(toolCallId);
      // An id of saved data if the graph could be drawn. Otherwise this repeats `content`.
      const id = result?.detailedContent;
      if (!asked || id === undefined || id === result?.content) return [done];

      const { title, ...options } = asked;
      // The first conversations with graphs have the data itself here.
      const graph = { ...options, ...(readGraph(id) ?? { csv: id }) };
      return [
        { type: "message", message: { id: toolCallId, role: "graph", text: title, graph } },
        done,
      ];
    }
    const chatEvent = toChatEvent(event);
    return chatEvent ? [chatEvent] : [];
  };
}

function toChatEvent(event: SessionEvent): ChatEvent | null {
  switch (event.type) {
    case "session.start":
      return event.data.selectedModel
        ? modelEvent(event.data.selectedModel, event.data.reasoningEffort)
        : null;
    case "session.model_change":
      return modelEvent(event.data.newModel, event.data.reasoningEffort);
    case "user.message":
      return {
        type: "message",
        message: {
          id: event.id,
          role: "user",
          text: event.data.content,
          files: event.data.attachments?.map(attachmentName),
        },
      };
    case "assistant.message_delta":
      return { type: "delta", id: event.data.messageId, text: event.data.deltaContent };
    case "assistant.message":
      if (!event.data.content) return null;
      return {
        type: "message",
        message: { id: event.data.messageId, role: "assistant", text: event.data.content },
      };
    case "session.mcp_server_status_changed":
      return serverEvent(event.data.serverName, event.data.status, event.data.error);
    case "assistant.usage": {
      const { inputTokens = 0, cacheReadTokens = 0, outputTokens = 0, copilotUsage } = event.data;
      const usage = {
        input: inputTokens,
        cached: cacheReadTokens,
        output: outputTokens,
        credits: (copilotUsage?.totalNanoAiu ?? 0) / NANO,
        models: [event.data.model],
      };
      return { type: "used", usage };
    }
    case "session.compaction_complete": {
      const { inputTokens, cacheReadTokens, outputTokens, model } =
        event.data.compactionTokensUsed ?? {};
      if (!model) return null;
      const usage = {
        input: inputTokens ?? 0,
        cached: cacheReadTokens ?? 0,
        output: outputTokens ?? 0,
        // The SDK doesn't tell what the summary cost.
        credits: 0,
        models: [model],
      };
      return { type: "used", usage };
    }
    case "session.error":
      return { type: "failed", error: event.data.message };
    case "session.idle":
      return { type: "finished" };
    default:
      return null;
  }
}

function modelEvent(model: string, effort: string | null | undefined): ChatEvent {
  return { type: "model", model, effort: (effort as Effort | undefined) ?? null };
}

type McpServerStatus = Extract<
  SessionEvent,
  { type: "session.mcp_server_status_changed" }
>["data"]["status"];

export function serverEvent(name: string, status: McpServerStatus, error?: string): ChatEvent {
  return { type: "server", name, problem: serverProblem(status, error) };
}

function serverProblem(status: McpServerStatus, error = "unknown error"): Problem | null {
  switch (status) {
    case "failed":
      return { code: "unexpected", detail: error };
    case "needs-auth":
      return { code: "mcp-needs-sign-in" };
    default:
      return null;
  }
}

type Attachment = NonNullable<UserMessageEvent["data"]["attachments"]>[number];

function attachmentName(attachment: Attachment): string {
  return ("displayName" in attachment && attachment.displayName) || "file";
}

/** Rebuilds a conversation from its saved events. */
export function restoreChat(events: SessionEvent[], translate: EventTranslator): ChatState {
  const state = events.flatMap(translate).reduce(applyChatEvent, emptyChat);
  return { ...state, running: false, activity: null, error: null };
}

type Metrics = Awaited<ReturnType<CopilotSession["rpc"]["usage"]["getMetrics"]>>;

/**
 * Totals since the conversation began, without summaries. Single usage events are not saved, but
 * these are.
 */
export function totalUsage({ modelMetrics, totalNanoAiu = 0 }: Metrics): Usage {
  return Object.values(modelMetrics)
    .flatMap((metric) => metric?.usage ?? [])
    .map((usage) => ({
      input: usage.inputTokens,
      cached: usage.cacheReadTokens,
      output: usage.outputTokens,
      credits: 0,
      models: [],
    }))
    .reduce(addUsage, {
      ...emptyChat.usage,
      credits: totalNanoAiu / NANO,
      models: Object.keys(modelMetrics),
    });
}
