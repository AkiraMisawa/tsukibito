import type { ChatSummary } from "../shared/chat.ts";
import { ChatList } from "./ChatList.tsx";
import type { Overview } from "./useOverview.ts";

type Props = { overview: Overview; onDelete: (id: string) => void };

/** 最初の画面。専門家をまたいで、まだ終わっていない依頼を出す。 */
export function HomePage({ overview: { chats, experts }, onDelete }: Props) {
  const inState = (state: string) => ({ request }: ChatSummary) => request?.state === state;
  const open = [...chats.filter(inState("waiting")), ...chats.filter(inState("working"))];

  return (
    <main>
      <div className="page">
        <p className={open.length > 0 ? "greeting" : "greeting alone"}>今日は何から片付けますか?</p>
        {open.length > 0 && (
          <>
            <h2>進んでいる依頼</h2>
            <ChatList chats={open} experts={experts} onDelete={onDelete} />
          </>
        )}
      </div>
    </main>
  );
}
