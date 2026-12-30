import { createContext, useContext } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import type { PullRequest } from "../shared/pullRequests.ts";

type State = PullRequest["state"];

/** How the pull requests that experts have opened stand, by their addresses */
export const StatesContext = createContext<ReadonlyMap<string, State>>(new Map());

/** The address of a pull request, without the part of its page that a link leads to */
const ADDRESS = /^https?:\/\/[^?#]+?\/pull\/\d+/;

const LINES: Record<State, string> = {
  open: "M4.5 5.3v5.4M11.5 10.7V6a2.5 2.5 0 0 0-2.5-2.5H7.5",
  merged: "M4.5 5.3v5.4M4.5 5.3c0 2.5 2.5 3.2 5.2 3.2",
  closed: "M4.5 5.3v5.4M11.5 10.7V7.5M9.8 1.8l3.4 3.4M13.2 1.8l-3.4 3.4",
};

/** What stands beside it has to say the state in words. */
export function PullRequestIcon({ state }: { state: State }) {
  return (
    <svg className={`pull-request-icon ${state}`} viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="4.5" cy="3.5" r="1.8" />
      <circle cx="4.5" cy="12.5" r="1.8" />
      <circle cx="11.5" cy={state === "merged" ? 8.5 : 12.5} r="1.8" />
      <path d={LINES[state]} />
    </svg>
  );
}

export function statesOf(chats: ChatSummary[]): ReadonlyMap<string, State> {
  const all = chats.flatMap(({ request }) => request?.pullRequests ?? []);
  return new Map(all.map(({ url, state }) => [url, state]));
}

/** How the pull request behind a link stands. undefined if no expert has opened it */
export function useStateBehind(link = ""): State | undefined {
  return useContext(StatesContext).get(ADDRESS.exec(link)?.[0] ?? "");
}
