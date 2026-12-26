import { useState } from "react";
import type { ChatSummary, Expert, ExpertRequest } from "../shared/chat.ts";
import type { Texts } from "../shared/locales/index.ts";
import { explain } from "../shared/problems.ts";
import { useLanguage, useTexts } from "./language.ts";
import { chatLink } from "./place.ts";

type Props = {
  chats: ChatSummary[];
  /** If given, requests to experts show the name of the expert */
  experts?: Expert[];
  currentId?: string;
  onDelete: (id: string) => void;
  onNavigate?: () => void;
};

export function ChatList({ chats, experts, currentId, onDelete, onNavigate }: Props) {
  const language = useLanguage();
  const allTexts = useTexts();
  const texts = allTexts.chats;
  const [deletingId, setDeletingId] = useState<string | null>(null);

  return (
    <ul className="chat-list">
      {chats.map((chat) => (
        <li key={chat.id} className={chat.id === currentId ? "current" : undefined}>
          {chat.id === deletingId ? (
            <div className="confirm">
              <span>{texts.deleteWarning}</span>
              <button
                type="button"
                onClick={() => {
                  setDeletingId(null);
                  onDelete(chat.id);
                }}
              >
                {texts.confirmDelete}
              </button>
              <button type="button" className="quiet" onClick={() => setDeletingId(null)}>
                {texts.cancel}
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
                  {describe(chat, allTexts, language, experts)}
                </span>
              </a>
              <button
                type="button"
                className="remove"
                aria-label={texts.delete(chat.title)}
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
  return <span className={`state ${state}`}>{useTexts().states[state]}</span>;
}

export function expertName(experts: Expert[], id: string): string {
  return experts.find((expert) => expert.id === id)?.name ?? id;
}

function describe(
  { request, excerpt, updatedAt }: ChatSummary,
  texts: Texts,
  language: string,
  experts?: Expert[],
): string {
  if (excerpt) return excerpt;
  const name = request && experts && expertName(experts, request.expert);
  const automatic = request?.trigger && texts.chats.automatic;
  const ending = request?.problem ? explain(texts, request.problem) : request?.conclusion;
  return [name, automatic, formatDate(updatedAt, language), ending].filter(Boolean).join(" · ");
}

export function formatDate(iso: string, language: string): string {
  const date = new Date(iso);
  const today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(language, today ? { timeStyle: "short" } : { dateStyle: "medium" });
}
