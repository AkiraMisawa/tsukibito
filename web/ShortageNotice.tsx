import { makePlan } from "../shared/plan.ts";
import type { Task } from "../shared/tasks.ts";
import { useTaskTexts } from "./taskTexts.ts";
import type { Board } from "./useBoard.ts";
import type { TaskActions } from "./useTaskActions.tsx";

type Props = { board: Board; actions: Pick<TaskActions, "letPlanChoose" | "copy"> };

/** Says that a deadline can't be met, and what the user can do about it. */
export function ShortageNotice({ board, actions }: Props) {
  const { texts, fullDay, nameDue, nameDuration } = useTaskTexts();
  const { open, plan, late, situation } = board;
  const { shortage } = plan;
  if (!shortage) return null;

  const { minutes, byChoice } = shortage;
  const missing = [nameDuration(minutes), nameDue(shortage)] as const;
  if (byChoice) {
    return (
      <div className="notice" role="alert">
        <p>{texts.shortageByChoice(...missing)}</p>
        <button type="button" onClick={() => void actions.letPlanChoose(open)}>
          {texts.letPlanChoose}
        </button>
      </div>
    );
  }
  const workday = { ...situation.workday, buffer: 0 };
  const bufferHelps = !makePlan(open, { ...situation, workday }).shortage;
  /** The day on which the plan ends a task */
  const endOf = (task: Task) =>
    plan.days.findLast(({ blocks }) => blocks.some((block) => block.task === task))?.day;
  const askable = open.find((task) => task.asker && late.has(task) && endOf(task)! > task.due!);
  return (
    <div className="notice" role="alert">
      <p>{texts.shortage(...missing)}</p>
      {bufferHelps && <p>{texts.useBuffer}</p>}
      {askable && (
        <button
          type="button"
          onClick={() => {
            const { asker, title } = askable;
            void actions.copy(texts.askForTimeText(asker, title, fullDay(endOf(askable)!)));
          }}
        >
          {texts.askForTime(askable.asker)}
        </button>
      )}
    </div>
  );
}
