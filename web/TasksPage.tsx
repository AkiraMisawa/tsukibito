import { lazy, Suspense, useEffect, useState } from "react";
import { explain, type Problem } from "../shared/problems.ts";
import type { Project } from "../shared/projects.ts";
import type { Task } from "../shared/tasks.ts";
import { fetchFinishedTasks, toProblem } from "./api.ts";
import { useTexts } from "./language.ts";
import { TASK_VIEWS, tasksLink, type TasksView } from "./place.ts";
import { Tabs } from "./Tabs.tsx";
import { TaskCalendar } from "./TaskCalendar.tsx";
import { TaskIntake } from "./TaskIntake.tsx";
import { TaskList } from "./TaskList.tsx";
import { TaskPane } from "./TaskPane.tsx";
import { ShortageNotice } from "./ShortageNotice.tsx";
import type { Board } from "./useBoard.ts";
import { useTaskActions } from "./useTaskActions.tsx";

const FinishedTasks = lazy(() => import("./FinishedTasks.tsx"));

type Props = {
  board: Board;
  view: TasksView;
  /** The id of the open task */
  current?: string;
  projects: Project[];
  onChange: () => Promise<void>;
  onCalendarsChange: () => Promise<void>;
};

/** What the user has to do: taking it in, the plan as a list or a calendar, and what is finished */
export function TasksPage(props: Props) {
  const { board, view, current, projects, onChange, onCalendarsChange } = props;
  const allTexts = useTexts();
  const texts = allTexts.tasks;
  const [problem, setProblem] = useState<Problem | null>(null);
  const [finished, setFinished] = useState<Task[]>();
  const report = (error: unknown) => setProblem(toProblem(error));
  const { actions, news } = useTaskActions(async () => {
    setProblem(null);
    await onChange();
  }, report);
  const task = [...board.tasks, ...(finished ?? [])].find(({ id }) => id === current);

  useEffect(() => {
    if (view === "finished") fetchFinishedTasks().then(setFinished, report);
  }, [view, board.tasks]);

  return (
    <div className="with-panel">
      <main>
        <div className={view === "list" ? "column tasks" : "column wide tasks"}>
          {problem && (
            <p className="notice error" role="alert">
              {explain(allTexts, problem)}
            </p>
          )}
          <TaskIntake
            board={board}
            projects={projects}
            onAdd={actions.add}
            onChangeDue={actions.changeDue}
          />
          <Tabs
            label={texts.views.label}
            tabs={TASK_VIEWS.map((each) => ({
              label: texts.views[each],
              link: tasksLink(each),
              current: each === view,
            }))}
          />
          {view !== "finished" && <ShortageNotice board={board} actions={actions} />}
          {view === "list" && <TaskList board={board} current={current} onDone={actions.setDone} />}
          {view === "calendar" && (
            <TaskCalendar
              board={board}
              current={current}
              actions={actions}
              onCalendarsChange={onCalendarsChange}
            />
          )}
          {view === "finished" && finished && (
            <Suspense>
              <FinishedTasks tasks={finished} projects={projects} />
            </Suspense>
          )}
        </div>
      </main>
      {task && (
        <TaskPane key={task.id} task={task} projects={projects} view={view} actions={actions} />
      )}
      {news}
    </div>
  );
}
