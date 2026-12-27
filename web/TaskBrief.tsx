import { tasksLink } from "./place.ts";
import { useTaskTexts } from "./taskTexts.ts";
import type { Board } from "./useBoard.ts";

/** What the plan says about today, in one line */
export function TaskBrief({ board: { open, plan, today } }: { board: Board }) {
  const { texts, nameDue, nameDuration } = useTaskTexts();
  if (open.length === 0) return null;
  const { days, shortage } = plan;
  const blocks = days.find(({ day }) => day === today)?.blocks ?? [];
  const count = new Set(blocks.map(({ task }) => task)).size;
  return (
    <p>
      {texts.brief(count)}{" "}
      {shortage && `${texts.missing(nameDuration(shortage.minutes), nameDue(shortage))} `}
      <a href={tasksLink()}>{texts.seePlan}</a>
    </p>
  );
}
