import type { ChatSummary } from "../shared/chat.ts";
import { ChatList } from "./ChatList.tsx";
import { useTexts } from "./language.ts";
import type { Overview } from "./useOverview.ts";

type Props = { overview: Overview; onDelete: (id: string) => void };

/** The first page, with the open requests of all experts */
export function HomePage({ overview: { chats, experts }, onDelete }: Props) {
  const texts = useTexts().home;
  const inState = (state: string) => ({ request }: ChatSummary) => request?.state === state;
  const ended = chats.filter(({ request }) => request?.unread && request.state === "done");
  const open = [...chats.filter(inState("waiting")), ...chats.filter(inState("working"))];

  return (
    <main>
      <div className="page">
        <p className={open.length + ended.length > 0 ? "greeting" : "greeting alone"}>
          {texts.greeting}
        </p>
        {ended.length > 0 && (
          <>
            <h2>{texts.ended}</h2>
            <ChatList chats={ended} experts={experts} onDelete={onDelete} />
          </>
        )}
        {open.length > 0 && (
          <>
            <h2>{texts.openRequests}</h2>
            <ChatList chats={open} experts={experts} onDelete={onDelete} />
          </>
        )}
      </div>
    </main>
  );
}
