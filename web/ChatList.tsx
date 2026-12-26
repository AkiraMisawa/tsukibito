import { useState } from "react";
import type { ChatSummary, Expert, ExpertRequest } from "../shared/chat.ts";
import { chatLink } from "./place.ts";

const STATES: Record<ExpertRequest["state"], string> = {
  working: "作業中",
  waiting: "確認待ち",
  done: "完了",
};

type Props = {
  chats: ChatSummary[];
  /** 渡すと、専門家への依頼にその名前を付ける */
  experts?: Expert[];
  currentId?: string;
  onDelete: (id: string) => void;
  onNavigate?: () => void;
};

export function ChatList({ chats, experts, currentId, onDelete, onNavigate }: Props) {
  const [deletingId, setDeletingId] = useState<string | null>(null);

  return (
    <ul className="chat-list">
      {chats.map((chat) => (
        <li key={chat.id} className={chat.id === currentId ? "current" : undefined}>
          {chat.id === deletingId ? (
            <div className="confirm">
              <span>消すと元に戻せません</span>
              <button
                type="button"
                onClick={() => {
                  setDeletingId(null);
                  onDelete(chat.id);
                }}
              >
                消す
              </button>
              <button type="button" className="quiet" onClick={() => setDeletingId(null)}>
                やめる
              </button>
            </div>
          ) : (
            <>
              <a
                href={chatLink(chat.id)}
                aria-current={chat.id === currentId ? "page" : undefined}
                onClick={onNavigate}
              >
                <span className="title">{chat.title}</span>
                <span className="detail">
                  {chat.request && !chat.excerpt && <StateBadge state={chat.request.state} />}
                  {describe(chat, experts)}
                </span>
              </a>
              <button
                type="button"
                className="remove"
                aria-label={`「${chat.title}」を削除`}
                onClick={() => setDeletingId(chat.id)}
              >
                ×
              </button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

export function StateBadge({ state }: { state: ExpertRequest["state"] }) {
  return <span className={`state ${state}`}>{STATES[state]}</span>;
}

export function expertName(experts: Expert[], id: string): string {
  return experts.find((expert) => expert.id === id)?.name ?? id;
}

function describe({ request, excerpt, updatedAt }: ChatSummary, experts?: Expert[]): string {
  if (excerpt) return excerpt;
  const name = request && experts && expertName(experts, request.expert);
  return [name, formatDate(updatedAt), request?.conclusion].filter(Boolean).join(" · ");
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  const today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString("ja-JP", today ? { timeStyle: "short" } : { dateStyle: "medium" });
}
