import { useEffect, useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import { fetchChats } from "./api.ts";
import { ChatList } from "./ChatList.tsx";
import { expertLink, newExpertLink, type Place } from "./place.ts";
import type { Overview } from "./useOverview.ts";

const SEARCH_DELAY_MS = 200;

type Props = {
  overview: Overview;
  place: Place;
  onDelete: (id: string) => void;
  onError: (error: unknown) => void;
  onNavigate: () => void;
};

export function Sidebar({ overview, place, onDelete, onError, onNavigate }: Props) {
  const { chats, experts } = overview;
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<ChatSummary[] | null>(null);
  const currentId = place.kind === "chat" ? place.id : undefined;
  const currentExpert =
    place.kind === "expert" ? place.id : chats.find(({ id }) => id === currentId)?.request?.expert;
  const list = { currentId, onDelete, onNavigate };

  useEffect(() => {
    if (!query.trim()) return setFound(null);
    let current = true;
    const search = () =>
      fetchChats(query).then((chats) => current && setFound(chats), (error) => current && onError(error));
    const timer = setTimeout(search, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, chats]);

  return (
    <nav className="sidebar" aria-label="会話と専門家">
      <a className="new-chat" href="#" onClick={onNavigate}>
        新しい会話
      </a>
      <input
        type="search"
        placeholder="会話と依頼を検索"
        aria-label="会話と依頼を検索"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {found ? (
        <>
          {found.length === 0 && <p className="none">見つかりませんでした</p>}
          <ChatList {...list} chats={found} experts={experts} />
        </>
      ) : (
        <div className="sections">
          <h2>専門家</h2>
          <ul className="chat-list">
            {experts.map(({ id, name }) => {
              const waiting = chats.filter(
                ({ request }) => request?.expert === id && request.state === "waiting",
              ).length;
              return (
                <li key={id} className={id === currentExpert ? "current" : undefined}>
                  <a href={expertLink(id)} onClick={onNavigate}>
                    <span className="title">{name}</span>
                  </a>
                  {waiting > 0 && (
                    <span className="count" title={`確認待ち ${waiting}件`}>
                      {waiting}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <a className="add" href={newExpertLink} onClick={onNavigate}>
            専門家を作る
          </a>
          <h2>会話</h2>
          <ChatList {...list} chats={chats.filter(({ request }) => !request)} />
        </div>
      )}
    </nav>
  );
}
