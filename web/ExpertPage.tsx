import { useState } from "react";
import type { ChatSummary, Expert, ExpertRequest } from "../shared/chat.ts";
import { ChatList } from "./ChatList.tsx";

const FILTERS: [ExpertRequest["state"] | null, string][] = [
  [null, "すべて"],
  ["waiting", "確認待ち"],
  ["working", "作業中"],
  ["done", "完了"],
];

type Props = { expert: Expert; chats: ChatSummary[]; onDelete: (id: string) => void };

/** 専門家の紹介と、これまでの依頼の一覧 */
export function ExpertPage({ expert, chats, onDelete }: Props) {
  const [filter, setFilter] = useState<ExpertRequest["state"] | null>(null);
  const requests = chats.filter(({ request }) => request?.expert === expert.id);
  const shown = requests.filter(({ request }) => !filter || request!.state === filter);

  return (
    <main>
      <div className="page">
        <h2>{expert.name}</h2>
        <p>{expert.description}</p>
        {expert.problem && <p className="notice">この専門家は使えません: {expert.problem}</p>}
        <div className="filters" role="group" aria-label="状態で絞り込む">
          {FILTERS.map(([state, label]) => (
            <button
              key={label}
              type="button"
              className="quiet"
              aria-pressed={filter === state}
              onClick={() => setFilter(state)}
            >
              {label}
            </button>
          ))}
        </div>
        {shown.length === 0 && !expert.problem && (
          <p className="none">
            {requests.length === 0 ? "依頼はまだありません。下から直接頼めます" : "当てはまる依頼はありません"}
          </p>
        )}
        <ChatList chats={shown} onDelete={onDelete} />
      </div>
    </main>
  );
}
