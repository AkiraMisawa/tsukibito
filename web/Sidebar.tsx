import { useEffect, useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import { fetchChats } from "./api.ts";
import { ChatList } from "./ChatList.tsx";
import { useTexts } from "./language.ts";
import { expertLink, newExpertLink, settingsLink, triggersLink, usageLink, type Place } from "./place.ts";
import type { Overview } from "./useOverview.ts";

const SEARCH_DELAY_MS = 200;
const PAGES = [
  { kind: "triggers", link: triggersLink },
  { kind: "usage", link: usageLink },
  { kind: "settings", link: settingsLink },
] as const;

type Props = {
  overview: Overview;
  place: Place;
  onDelete: (id: string) => void;
  onError: (error: unknown) => void;
  onNavigate: () => void;
};

export function Sidebar({ overview, place, onDelete, onError, onNavigate }: Props) {
  const texts = useTexts().sidebar;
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
    <nav className="sidebar" aria-label={texts.label}>
      <a className="new-chat" href="#" onClick={onNavigate}>
        {texts.newChat}
      </a>
      <input
        type="search"
        placeholder={texts.search}
        aria-label={texts.search}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {found ? (
        <>
          {found.length === 0 && <p className="none">{texts.notFound}</p>}
          <ChatList {...list} chats={found} experts={experts} />
        </>
      ) : (
        <div className="sections">
          <h2>{texts.experts}</h2>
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
                    <span className="count" title={texts.waiting(waiting)}>
                      {waiting}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <a className="add" href={newExpertLink} onClick={onNavigate}>
            {texts.newExpert}
          </a>
          <h2>{texts.chats}</h2>
          <ChatList {...list} chats={chats.filter(({ request }) => !request)} />
        </div>
      )}
      <div className="pages">
        {PAGES.map(({ kind, link }) => (
          <a
            key={kind}
            href={link}
            aria-current={place.kind === kind ? "page" : undefined}
            onClick={onNavigate}
          >
            {texts[kind]}
          </a>
        ))}
      </div>
    </nav>
  );
}
