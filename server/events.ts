import type { CopilotSession, SessionEvent, UserMessageEvent } from "@github/copilot-sdk";
import {
  addUsage,
  applyChatEvent,
  emptyChat,
  type ChatEvent,
  type ChatState,
  type Usage,
} from "../shared/chat.ts";
import type { Problem } from "../shared/problems.ts";

/** AI credits arrive in billionths. */
const NANO = 1e9;

/** Translates an SDK event. Events the UI has no use for become an empty list. */
export function toChatEvents(event: SessionEvent): ChatEvent[] {
  if (event.type === "tool.execution_start") {
    const { toolName, toolCallId, mcpServerName, mcpToolName } = event.data;
    const activity: ChatEvent = {
      type: "activity",
      activity: { tool: mcpToolName ?? toolName, server: mcpServerName },
    };
    if (toolName !== "ask_expert") return [activity];

    const { title = "", request } = event.data.arguments as { title?: string; request?: string };
    const message = { id: toolCallId, role: "request" as const, text: title, requestId: request };
    return [{ type: "message", message }, activity];
  }
  const chatEvent = toChatEvent(event);
  return chatEvent ? [chatEvent] : [];
}

function toChatEvent(event: SessionEvent): ChatEvent | null {
  switch (event.type) {
    case "session.start":
      return event.data.selectedModel ? { type: "model", model: event.data.selectedModel } : null;
    case "session.model_change":
      return { type: "model", model: event.data.newModel };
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
    case "tool.execution_complete":
      return { type: "activity", activity: null };
    case "session.mcp_server_status_changed":
      return serverEvent(event.data.serverName, event.data.status, event.data.error);
    case "assistant.usage": {
      const { inputTokens = 0, cacheReadTokens = 0, outputTokens = 0, copilotUsage } = event.data;
      const credits = (copilotUsage?.totalNanoAiu ?? 0) / NANO;
      const usage = { input: inputTokens, cached: cacheReadTokens, output: outputTokens, credits };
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
export function restoreChat(events: SessionEvent[]): ChatState {
  const state = events.flatMap(toChatEvents).reduce(applyChatEvent, emptyChat);
  return { ...state, running: false, activity: null, error: null };
}

type Metrics = Awaited<ReturnType<CopilotSession["rpc"]["usage"]["getMetrics"]>>;

/** Totals since the conversation began. Single usage events are not saved, but these are. */
export function totalUsage({ modelMetrics, totalNanoAiu = 0 }: Metrics): Usage {
  return Object.values(modelMetrics)
    .flatMap((metric) => metric?.usage ?? [])
    .map((usage) => ({
      input: usage.inputTokens,
      cached: usage.cacheReadTokens,
      output: usage.outputTokens,
      credits: 0,
    }))
    .reduce(addUsage, { ...emptyChat.usage, credits: totalNanoAiu / NANO });
}
