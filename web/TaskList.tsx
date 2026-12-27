import type { ReactNode } from "react";
import type { DayPlan } from "../shared/plan.ts";
import type { Task } from "../shared/tasks.ts";
import { TaskRow } from "./TaskRow.tsx";
import { useTaskTexts } from "./taskTexts.ts";
import type { Board } from "./useBoard.ts";

type Props = {
  board: Board;
  /** The id of the open task */
  current?: string;
  onDone: (task: Task, done: boolean) => void;
};

/** The open tasks in the order of the plan, each on the day on which it begins */
export function TaskList({ board, current, onDone }: Props) {
  const { texts, nameDay } = useTaskTexts();
  const { tasks, open, plan, late } = board;
  const { days, waiting, undated, unplanned } = groupTasks(board);
  const lastDay = new Map(
    plan.days.flatMap(({ day, blocks }) => blocks.map(({ task }) => [task, day] as const)),
  );
  const finished = tasks
    .filter(({ doneAt }) => doneAt)
    .sort((a, b) => b.doneAt!.localeCompare(a.doneAt!));

  const rows = (tasks: Task[], describe?: (task: Task) => string | false) => (
    <ul>
      {tasks.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          note={describe?.(task) || undefined}
          late={late.has(task)}
          current={task.id === current}
          onDone={onDone}
        />
      ))}
    </ul>
  );
  const renderDay = ({ day, tasks }: Group, title: string, whenEmpty?: string) => (
    <DaySection key={day} title={title} plan={plan.days.find((each) => each.day === day)}>
      {tasks.length === 0 && <p className="dim small">{whenEmpty}</p>}
      {rows(tasks, (task) => {
        const last = lastDay.get(task)!;
        return last > day && texts.goesOn(nameDay(last));
      })}
    </DaySection>
  );
  const renderRest = (title: string, tasks: Task[], describe?: (task: Task) => string) =>
    tasks.length > 0 && <DaySection title={title}>{rows(tasks, describe)}</DaySection>;

  if (tasks.length === 0) return <p className="dim">{texts.none}</p>;
  const [now, ...later] = days;
  return (
    <>
      {open.length > 0 && renderDay(now!, texts.forToday, texts.nothingToday)}
      {later.map((group) => renderDay(group, nameDay(group.day)))}
      {renderRest(texts.unplanned, unplanned)}
      {renderRest(texts.waiting, waiting, ({ start }) => texts.waitsUntil(nameDay(start!)))}
      {renderRest(texts.undated, undated)}
      {finished.length > 0 && (
        <details open={open.length === 0}>
          <summary>{texts.recent(finished.length)}</summary>
          {rows(finished)}
        </details>
      )}
    </>
  );
}

type Group = { day: string; tasks: Task[] };

/** Every open task is in exactly one group. The first day is today, even if nothing is left for it. */
function groupTasks({ open, today, plan }: Board) {
  const isWaiting = ({ start }: Task) => start !== null && start > today;
  // What is not due gives way to everything else, so the day that the plan finds for it says little.
  const isUndated = (task: Task) => !task.due && !task.day;
  const seen = new Set<Task>();
  const days: Group[] = [{ day: today, tasks: [] }];
  for (const { day, blocks } of plan.days) {
    const tasks = [...new Set(blocks.map(({ task }) => task))].filter(
      (task) => !seen.has(task) && !isWaiting(task) && (day === today || !isUndated(task)),
    );
    tasks.forEach((task) => seen.add(task));
    if (day === today) days[0]!.tasks = tasks;
    else if (tasks.length > 0) days.push({ day, tasks });
  }
  const rest = open.filter((task) => !seen.has(task));
  const left = rest.filter((task) => !isWaiting(task));
  return {
    days,
    waiting: rest.filter(isWaiting),
    undated: left.filter(isUndated),
    unplanned: left.filter((task) => !isUndated(task)),
  };
}

type SectionProps = {
  title: string;
  /** Shows how full the day is */
  plan?: DayPlan;
  children: ReactNode;
};

function DaySection({ title, plan, children }: SectionProps) {
  const { texts, nameDuration } = useTaskTexts();
  const used = plan?.blocks.reduce((sum, { from, to }) => sum + to - from, 0) ?? 0;
  return (
    <section aria-label={title}>
      <div className="day-title">
        <h2>{title}</h2>
        {plan && (
          <span className="small dim">
            <span className="gauge" aria-hidden="true">
              <i style={{ width: `${(100 * used) / plan.room}%` }} />
            </span>
            {texts.room(nameDuration(used), nameDuration(plan.room))}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}
