import type { CopilotSession, SessionEvent, UserMessageEvent } from "@microsoft/copilot-sdk";
import {
  addUsage,
  applyChatEvent,
  emptyChat,
  type ChatEvent,
  type ChatState,
  type Usage,
} from "../../shared/chat.ts";
import type { Effort } from "../../shared/effort.ts";
import { providerOf } from "../../shared/models.ts";
import { isBeforeEnd, toMessage } from "../appMessages.ts";
import type { GraphData } from "../graphStore.ts";
import { serverProblem } from "../mcp.ts";
import { ToolEvents } from "../toolEvents.ts";

/** AI credits arrive in billionths. */
const NANO = 1e9;
/** The status with which a server gives up waiting for a request */
const TIMED_OUT = 408;

/** Translates an SDK event. Events the UI has no use for become an empty list. */
export type EventTranslator = (event: SessionEvent) => ChatEvent[];

/**
 * Returns a translator for the events of one conversation, which it has to get in their order.
 * `readGraph` returns the data that draw_graph saved. `hasCredits` tells whether Copilot bills the
 * replies, and not Azure OpenAI, until an event names the model.
 */
export function eventTranslator(readGraph: (id: string) => GraphData | null, hasCredits = true): EventTranslator {
  const tools = new ToolEvents(readGraph);
  /** Whether the last call of the model got no complete answer, because there was no connection */
  let isCutOff = false;

  return (event) => {
    if (event.type === "model.call_failure") isCutOff = event.data.failureKind === "transport";
    if (event.type === "assistant.usage") isCutOff = false;
    if (event.type === "tool.execution_start") {
      const { toolName, toolCallId, mcpServerName, mcpToolName } = event.data;
      return tools.started({
        id: toolCallId,
        tool: mcpToolName ?? toolName,
        server: mcpServerName,
        input: event.data.arguments,
      });
    }
    if (event.type === "tool.execution_complete") {
      const { toolCallId, result } = event.data;
      // Without a log this repeats `content`.
      const log = result?.detailedContent;
      return tools.finished(toolCallId, log === result?.content ? undefined : log);
    }
    const chatEvent = toChatEvent(event, hasCredits, isCutOff);
    if (chatEvent?.type === "model") hasCredits = providerOf(chatEvent.model) === "copilot";
    return chatEvent ? [chatEvent] : [];
  };
}

function toChatEvent(event: SessionEvent, hasCredits: boolean, isCutOff: boolean): ChatEvent | null {
  switch (event.type) {
    case "session.start":
      return event.data.selectedModel
        ? modelEvent(event.data.selectedModel, event.data.reasoningEffort)
        : null;
    case "session.model_change":
      return modelEvent(event.data.newModel, event.data.reasoningEffort);
    case "user.message": {
      const { content, attachments } = event.data;
      if (isBeforeEnd(content)) return null;
      return { type: "message", message: toMessage(event.id, content, attachments?.map(attachmentName)) };
    }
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
        ...(hasCredits && copilotUsage?.totalNanoAiu === undefined && { unreported: 1 }),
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
        ...(hasCredits && { unreported: 1 }),
        models: [model],
      };
      return { type: "used", usage };
    }
    case "session.error": {
      const { errorType, errorCode, message, statusCode } = event.data;
      // Other codes of a quota mean that the account can't be charged at all.
      const isLimit = errorType === "rate_limit" || errorCode?.endsWith("quota_exceeded");
      const isOutage = !isLimit && (statusCode === undefined ? isCutOff : statusCode >= 500 || statusCode === TIMED_OUT);
      return { type: "failed", error: message, ...(isLimit && { limit: {} }), ...(isOutage && { outage: true }) };
    }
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
export function totalUsage({ modelMetrics, totalNanoAiu = 0, providerModelMetrics = [] }: Metrics): Usage {
  const incomplete = providerModelMetrics.filter(({ modelDisplayName = "", metrics }) => {
    const { aiCreditsStatus = "complete" } = metrics;
    return providerOf(modelDisplayName) === "copilot" && aiCreditsStatus !== "complete";
  });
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
      ...(incomplete.length > 0 && { unreported: incomplete.length }),
      models: Object.keys(modelMetrics),
    });
}
