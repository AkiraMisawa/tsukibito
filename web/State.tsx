import type { ReactNode } from "react";
import type { ChatSummary, ExpertRequest } from "../shared/chat.ts";
import { stateOf } from "../shared/chatState.ts";
import { useTexts } from "./language.ts";
import { chatLink } from "./place.ts";

type State = ExpertRequest["state"];

const ICONS: Record<State, string> = {
  queued: "M3 6h.01M6 6h.01M9 6h.01",
  waiting: "M4 4.2a2 2 0 1 1 2.9 1.8C6.3 6.3 6 6.7 6 7.3M6 9.9v.01",
  working: "M6 1.8a4.2 4.2 0 1 1-4.2 4.2",
  done: "M2.6 6.3l2.3 2.3 4.5-5",
};

type ChipProps = {
  /** Whose picture stands in front of the words */
  state: State;
  children: ReactNode;
};

/** A few words on how something stands. The picture is the one of the lists, never a box that looks like a field to tick. */
export function Chip({ state, children }: ChipProps) {
  return (
    <span className={`chip ${state}`}>
      <svg className={`mark ${state}`} viewBox="0 0 12 12" aria-hidden="true">
        <path d={ICONS[state]} />
      </svg>
      {children}
    </span>
  );
}

export function StateChip({ state }: { state: State }) {
  return <Chip state={state}>{useTexts().states[state]}</Chip>;
}

type MarkProps = {
  state: State;
  /** What it says to those who don't see it, if not the name of the state */
  label?: string;
};

/** A small picture of a state */
export function StateMark({ state, label }: MarkProps) {
  const { states } = useTexts();
  return (
    <svg className={`mark ${state}`} viewBox="0 0 12 12" role="img" aria-label={label ?? states[state]}>
      <path d={ICONS[state]} />
    </svg>
  );
}

/** For what doesn't hold or work */
export function FailedMark({ label }: { label: string }) {
  return (
    <svg className="mark failed" viewBox="0 0 12 12" role="img" aria-label={label}>
      <path d="M3 3l6 6M9 3L3 9" />
    </svg>
  );
}

/** A conversation named in a sentence, with its state in front of it */
export function ChatChip({ chat }: { chat: ChatSummary }) {
  const state = stateOf(chat);
  return (
    <a className="chat-chip" href={chatLink(chat.id)}>
      {state && <StateMark state={state} />}
      {chat.title}
    </a>
  );
}
