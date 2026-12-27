import type { ChatSummary, ExpertRequest } from "../shared/chat.ts";
import { useTexts } from "./language.ts";
import { chatLink } from "./place.ts";
import { stateOf } from "./requests.ts";

type State = ExpertRequest["state"];

export function StateChip({ state }: { state: State }) {
  return <span className={`chip ${state}`}>{useTexts().states[state]}</span>;
}

const ICONS: Record<State, string> = {
  queued: "M3 6h.01M6 6h.01M9 6h.01",
  waiting: "M4 4.2a2 2 0 1 1 2.9 1.8C6.3 6.3 6 6.7 6 7.3M6 9.9v.01",
  working: "M6 1.8a4.2 4.2 0 1 1-4.2 4.2",
  done: "M2.6 6.3l2.3 2.3 4.5-5",
};

/** A conversation named in a sentence, with its state in front of it */
export function ChatChip({ chat }: { chat: ChatSummary }) {
  const texts = useTexts();
  const state = stateOf(chat);
  return (
    <a className="chat-chip" href={chatLink(chat.id)}>
      {state && (
        <svg
          className={`mark ${state}`}
          viewBox="0 0 12 12"
          role="img"
          aria-label={texts.states[state]}
        >
          <path d={ICONS[state]} />
        </svg>
      )}
      {chat.title}
    </a>
  );
}
