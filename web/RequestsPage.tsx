import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import type { Project } from "../shared/projects.ts";
import { fetchChats } from "./api.ts";
import { useTexts } from "./language.ts";
import { PageMain } from "./PageMain.tsx";
import type { RequestColumn } from "./RequestGrid.tsx";
import { byUrgency } from "./requests.ts";

const RequestGrid = lazy(() => import("./RequestGrid.tsx"));

const SEARCH_DELAY_MS = 200;
const COLUMNS: RequestColumn[] = [
  "state",
  "expert",
  "project",
  "title",
  "conclusion",
  "origin",
  "updatedAt",
];

type Props = {
  chats: ChatSummary[];
  projects: Project[];
  /** Only the requests of one expert */
  expert?: string;
  onError: (error: unknown) => void;
};

/** All conversations, or the requests of one expert, to look through and to search */
export function RequestsPage({ chats, projects, expert, onError }: Props) {
  const texts = useTexts().requests;
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<ChatSummary[] | null>(null);
  const shown = useMemo(
    () => byUrgency(found ?? chats).filter(({ request }) => !expert || request?.expert === expert),
    [found, chats, expert],
  );

  const names = useMemo(() => new Map(projects.map(({ id, name }) => [id, name])), [projects]);
  const columns = useMemo(() => {
    const left = [...(expert ? ["expert"] : []), ...(names.size === 0 ? ["project"] : [])];
    return COLUMNS.filter((name) => !left.includes(name));
  }, [names, expert]);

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
    <PageMain className="sheet">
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
          <RequestGrid label={texts.label} chats={shown} columns={columns} projects={names} />
        </Suspense>
      )}
    </PageMain>
  );
}
