import type { ReactNode } from "react";
import type { Task } from "../shared/tasks.ts";
import { tasksLink } from "./place.ts";
import { useTaskTexts } from "./taskTexts.ts";

type Props = {
  task: Task;
  /** What else to say about it */
  note?: string;
  /** Whether the plan ends it too late */
  late: boolean;
  /** Whether it is open beside the list */
  current?: boolean;
  /** What else the user can do with it */
  children?: ReactNode;
  onDone: (task: Task, done: boolean) => void;
};

/** A task in a list, with a box to finish it */
export function TaskRow({ task, note, late, current, children, onDone }: Props) {
  const { texts, today, nameDue, nameDuration } = useTaskTexts();
  const { id, title, asker, minutes, day, due, doneAt } = task;
  const done = doneAt !== null;
  const isOver = due !== null && due < today;
  const about = done
    ? [asker || texts.self]
    : [asker || texts.self, nameDuration(minutes), day && texts.chosenDay, note];

  return (
    <li className={done ? "task-row done" : "task-row"}>
      <button
        type="button"
        role="checkbox"
        className="task-check"
        aria-checked={done}
        aria-label={(done ? texts.reopen : texts.finish)(title)}
        onClick={() => onDone(task, !done)}
      >
        <svg viewBox="0 0 18 18" width="16" height="16" fill="none" aria-hidden="true">
          <path d="M4 9.5l3.3 3.3L14 5.5" />
        </svg>
      </button>
      <a href={tasksLink("list", id)} aria-current={current ? "true" : undefined}>
        <b>{title}</b>
        <small>{about.filter(Boolean).join(" · ")}</small>
      </a>
      {!done && (
        <span className={late || isOver ? "due alert" : "due"}>
          {late && !isOver ? texts.tooLate(nameDue(task)) : nameDue(task)}
        </span>
      )}
      {children}
    </li>
  );
}
