import type { SessionEvent, UserMessageEvent } from "@github/copilot-sdk";
import { applyChatEvent, emptyChat, type ChatEvent, type ChatState } from "../shared/chat.ts";

/** SDKのイベントを会話のイベントに直す。画面に関係のないものはnullになる。 */
export function toChatEvent(event: SessionEvent): ChatEvent | null {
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
    case "session.error":
      return { type: "failed", error: event.data.message };
    case "session.idle":
      return { type: "finished" };
    default:
      return null;
  }
}

type Attachment = NonNullable<UserMessageEvent["data"]["attachments"]>[number];

function attachmentName(attachment: Attachment): string {
  return ("displayName" in attachment && attachment.displayName) || "添付ファイル";
}

/** 保存されたイベントから会話を組み立てる。 */
export function restoreChat(events: SessionEvent[]): ChatState {
  const state = events
    .map(toChatEvent)
    .filter((event) => event !== null)
    .reduce(applyChatEvent, emptyChat);
  return { ...state, running: false };
}
