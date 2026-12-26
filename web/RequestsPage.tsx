import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import { fetchChats } from "./api.ts";
import { useTexts } from "./language.ts";
import type { RequestColumn } from "./RequestGrid.tsx";
import { byUrgency } from "./requests.ts";

const RequestGrid = lazy(() => import("./RequestGrid.tsx"));

const SEARCH_DELAY_MS = 200;
const COLUMNS: RequestColumn[] = ["state", "expert", "title", "conclusion", "origin", "updatedAt"];
const COLUMNS_OF_ONE = COLUMNS.filter((name) => name !== "expert");

type Props = {
  chats: ChatSummary[];
  /** Only the requests of one expert */
  expert?: string;
  onError: (error: unknown) => void;
};

/** All conversations, or the requests of one expert, to look through and to search */
export function RequestsPage({ chats, expert, onError }: Props) {
  const texts = useTexts().requests;
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<ChatSummary[] | null>(null);
  const shown = useMemo(
    () => byUrgency(found ?? chats).filter(({ request }) => !expert || request?.expert === expert),
    [found, chats, expert],
  );

  useEffect(() => {
    if (!query.trim()) return setFound(null);
    let current = true;
    const search = () =>
      fetchChats(query).then(
        (chats) => current && setFound(chats),
        (error) => {
          if (!current) return;
          setFound([]);
          onError(error);
        },
      );
    const timer = setTimeout(search, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, chats]);

  return (
    <main className="sheet">
      <input
        type="search"
        placeholder={texts.search}
        aria-label={texts.search}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {shown.length === 0 ? (
        <p className="dim">{found ? texts.notFound : texts.none}</p>
      ) : (
        <Suspense>
          <RequestGrid
            label={texts.label}
            chats={shown}
            columns={expert ? COLUMNS_OF_ONE : COLUMNS}
          />
        </Suspense>
      )}
    </main>
  );
}
