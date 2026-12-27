import { useState } from "react";
import type { Project } from "../shared/projects.ts";
import type { Task } from "../shared/tasks.ts";
import { formatMoment } from "./dates.ts";
import { useLanguage } from "./language.ts";
import { tasksLink, type TasksView } from "./place.ts";
import { TaskFields } from "./TaskFields.tsx";
import { useTaskTexts } from "./taskTexts.ts";
import type { TaskActions } from "./useTaskActions.tsx";

type Props = { task: Task; projects: Project[]; view: TasksView; actions: TaskActions };

/** One task, beside the list or the calendar. Every change is saved at once. */
export function TaskPane({ task, projects, view, actions }: Props) {
  const { texts, nameDue } = useTaskTexts();
  const language = useLanguage();
  /** Counts how often to begin the fields again with what is saved */
  const [refused, setRefused] = useState(0);
  const { title, asker, doneAt, source } = task;

  return (
    <aside
      className={view === "calendar" ? "panel pane task-pane over" : "panel pane task-pane"}
      aria-label={texts.pane}
    >
      <header>
        <h2 title={title}>{title}</h2>
        <a className="plain" href={tasksLink(view)}>
          {texts.close}
        </a>
      </header>
      <div className="scroll">
        {doneAt ? (
          <dl>
            <dt>{texts.fields.asker}</dt>
            <dd>{asker || texts.self}</dd>
            <dt>{texts.fields.due}</dt>
            <dd>{nameDue(task)}</dd>
            <dt>{texts.finishedAt}</dt>
            <dd>{formatMoment(doneAt, language)}</dd>
          </dl>
        ) : (
          <>
            <TaskFields
              key={refused}
              draft={task}
              projects={projects}
              complete
              onChange={async (change) => {
                // A task always has a title.
                if (change.title === "") setRefused(refused + 1);
                else await actions.change(task, change);
              }}
            />
            <p className="small dim">{texts.dayHint}</p>
          </>
        )}
        {source && (
          <section>
            <h2>{texts.source}</h2>
            <blockquote className="source">{source}</blockquote>
          </section>
        )}
        <div className="choices">
          <button type="button" onClick={() => void actions.setDone(task, !doneAt)}>
            {doneAt ? texts.openAgain : texts.markDone}
          </button>
          {!doneAt && (
            <button
              type="button"
              className="plain alert"
              onClick={async () => {
                if (await actions.remove(task)) location.hash = tasksLink(view);
              }}
            >
              {texts.delete}
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
