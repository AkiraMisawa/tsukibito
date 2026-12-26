import { useEffect, useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import { deleteChat, fetchChats } from "./api.ts";

const SEARCH_DELAY_MS = 200;

type Props = {
  currentId: string | null;
  /** 変わるたびに一覧を読み直す */
  revision: string;
  onError: (error: unknown) => void;
  onNavigate: () => void;
};

export function Sidebar({ currentId, revision, onError, onNavigate }: Props) {
  const [query, setQuery] = useState("");
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const load = () =>
      fetchChats(query).then((found) => current && setChats(found), (error) => current && onError(error));
    const timer = setTimeout(load, query ? SEARCH_DELAY_MS : 0);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, revision]);

  async function remove(id: string) {
    setDeletingId(null);
    try {
      await deleteChat(id);
      setChats((shown) => shown?.filter((chat) => chat.id !== id) ?? null);
      if (id === currentId) location.hash = "";
    } catch (error) {
      onError(error);
    }
  }

  return (
    <nav className="sidebar" aria-label="履歴">
      <a className="new-chat" href="#" onClick={onNavigate}>
        新しい会話
      </a>
      <input
        type="search"
        placeholder="履歴を検索"
        aria-label="履歴を検索"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {chats?.length === 0 && (
        <p className="none">{query ? "見つかりませんでした" : "会話はまだありません"}</p>
      )}
      <ul>
        {chats?.map((chat) => (
          <li key={chat.id} className={chat.id === currentId ? "current" : undefined}>
            {chat.id === deletingId ? (
              <div className="confirm">
                <span>消すと元に戻せません</span>
                <button type="button" onClick={() => void remove(chat.id)}>
                  消す
                </button>
                <button type="button" className="quiet" onClick={() => setDeletingId(null)}>
                  やめる
                </button>
              </div>
            ) : (
              <>
                <a
                  href={`#${chat.id}`}
                  aria-current={chat.id === currentId ? "page" : undefined}
                  onClick={onNavigate}
                >
                  <span className="title">{chat.title}</span>
                  <span className="detail">{chat.excerpt ?? formatDate(chat.updatedAt)}</span>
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
    </nav>
  );
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  const today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString("ja-JP", today ? { timeStyle: "short" } : { dateStyle: "medium" });
}
