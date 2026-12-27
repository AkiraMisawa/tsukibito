import type { Task } from "../shared/tasks.ts";
import { tasksLink } from "./place.ts";
import { TaskRow } from "./TaskRow.tsx";
import { useTaskTexts } from "./taskTexts.ts";
import type { Board } from "./useBoard.ts";
import { useTaskActions } from "./useTaskActions.tsx";

type Props = {
  /** The id of the project */
  project: string;
  board: Board;
  onChange: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** The user's own tasks that belong to a project, those that are due first at first */
export function ProjectTasks({ project, board, onChange, onError }: Props) {
  const { texts } = useTaskTexts();
  const { actions, news } = useTaskActions(onChange, onError);
  const own = board.tasks.filter((task) => task.project === project);
  const [open, finished] = [
    own.filter(({ doneAt }) => !doneAt),
    own.filter(({ doneAt }) => doneAt),
  ];
  const deadline = ({ due, dueTime }: Task) => `${due ?? "9"} ${dueTime ?? "9"}`;

  const rows = (tasks: Task[]) => (
    <ul>
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} late={board.late.has(task)} onDone={actions.setDone} />
      ))}
    </ul>
  );
  return (
    <div className="tasks">
      {own.length === 0 && <p className="dim small">{texts.ofProject}</p>}
      {rows(open.sort((a, b) => deadline(a).localeCompare(deadline(b))))}
      {finished.length > 0 && (
        <details>
          <summary>{texts.recent(finished.length)}</summary>
          {rows(finished)}
        </details>
      )}
      <p className="small">
        <a href={tasksLink()}>{texts.seePlan}</a>
      </p>
      {news}
    </div>
  );
}
