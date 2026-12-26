import type { SessionEvent, UserMessageEvent } from "@github/copilot-sdk";
import { applyChatEvent, emptyChat, type ChatEvent, type ChatState } from "../shared/chat.ts";

const ACTIVITIES: Record<string, string> = {
  web_fetch: "ページを開いています",
  view: "資料を読んでいます",
  grep: "資料を探しています",
  glob: "資料を探しています",
  create: "知識を書いています",
  edit: "知識を書いています",
  skill: "手順を確かめています",
  ask_expert: "専門家の返事を待っています",
  save_expert: "専門家を作っています",
  find_requests: "過去の依頼を調べています",
  read_request: "過去の依頼を調べています",
  finish_request: "結論をまとめています",
};

/** SDKのイベントを会話のイベントに直す。画面に関係のないものは空になる。 */
export function toChatEvents(event: SessionEvent): ChatEvent[] {
  if (event.type === "tool.execution_start") {
    const { toolName, toolCallId, mcpServerName, mcpToolName } = event.data;
    const label = mcpServerName
      ? `${mcpServerName} の ${mcpToolName} を実行中`
      : (ACTIVITIES[toolName] ?? `${toolName} を実行中`);
    const activity: ChatEvent = { type: "activity", label };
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
      return { type: "activity", label: null };
    case "session.mcp_server_status_changed":
      return serverEvent(event.data.serverName, event.data.status, event.data.error);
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

/** MCPサーバーの接続状態を、利用者に伝えることがあるかどうかに直す。 */
export function serverEvent(name: string, status: McpServerStatus, error?: string): ChatEvent {
  switch (status) {
    case "failed":
      return { type: "server", name, problem: error ?? "理由は分かりません" };
    case "needs-auth":
      return { type: "server", name, problem: "ログインが必要なサーバーにはまだ対応していません" };
    default:
      return { type: "server", name, problem: null };
  }
}

type Attachment = NonNullable<UserMessageEvent["data"]["attachments"]>[number];

function attachmentName(attachment: Attachment): string {
  return ("displayName" in attachment && attachment.displayName) || "添付ファイル";
}

/** 保存されたイベントから会話を組み立てる。 */
export function restoreChat(events: SessionEvent[]): ChatState {
  const state = events.flatMap(toChatEvents).reduce(applyChatEvent, emptyChat);
  return { ...state, running: false, activity: null, error: null };
}
