import { useEffect } from "react";
import { minutesOf, toMinutes } from "../shared/days.ts";
import { isWorkday } from "../shared/plan.ts";
import { briefOf, useBriefSentence } from "./BriefView.tsx";
import { useTexts } from "./language.ts";
import { countProposals } from "./news.ts";
import { notify } from "./notify.ts";
import { homeLink } from "./place.ts";
import type { Board } from "./useBoard.ts";
import type { Overview } from "./useOverview.ts";

/** Where the browser remembers the last day on which the user was told */
const STORED = "briefed";

/**
 * Tells the user once on every working day that the brief is there. Nothing is said if they have seen
 * it, which they have if they look at it now or have said something today.
 */
export function useBriefNotification(board: Board | null, overview: Overview, isSeen: boolean): void {
  const texts = useTexts();
  const sentence = useBriefSentence();

  useEffect(() => {
    // A meeting can say that it is a day off.
    if (!board?.hasMeetings) return;
    const { today, situation, brief } = board;
    const isTime = isWorkday(today, situation) && minutesOf(situation.now) >= toMinutes(brief.time);
    if (!brief.notify || !isTime || localStorage.getItem(STORED) === today) return;
    localStorage.setItem(STORED, today);
    if (!isSeen) notify(texts.manager, { body: sentence(briefOf(board, overview), countProposals(overview)), tag: STORED }, homeLink);
  }, [board]);
}
