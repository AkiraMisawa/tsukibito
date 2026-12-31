import { useRef, useState } from "react";
import type { ChatSummary, Expert } from "../shared/chat.ts";
import type { Project } from "../shared/projects.ts";
import type { Task, TaskHelper, TaskMode } from "../shared/tasks.ts";
import { useGo } from "./beside.ts";
import { formatMoment } from "./dates.ts";
import { Edge } from "./Edge.tsx";
import { useLanguage } from "./language.ts";
import { tasksLink, type TasksView } from "./place.ts";
import { TaskFields } from "./TaskFields.tsx";
import { GiveTask, HelpedTask } from "./TaskHelper.tsx";
import { useTaskTexts } from "./taskTexts.ts";
import { useEscapeFrom } from "./useEscape.ts";
import type { TaskActions } from "./useTaskActions.tsx";

type Props = {
  task: Task;
  /** The request to the expert who does it */
  request?: ChatSummary;
  /** Who could do it */
  helper?: TaskHelper;
  experts: Expert[];
  modes: Record<string, TaskMode>;
  projects: Project[];
  view: TasksView;
  actions: TaskActions;
};

/** One task, beside the list or the calendar */
export function TaskPane(props: Props) {
  const { view } = props;
  const { title } = props.task;
  const { texts } = useTaskTexts();
  const go = useGo();
  const pane = useRef<HTMLElement>(null);
  useEscapeFrom(pane, () => go(tasksLink(view)));

  return (
    <aside
      className={view === "calendar" ? "panel pane task-pane over" : "panel pane task-pane"}
      aria-label={texts.pane}
      ref={pane}
    >
      <Edge of="pane" />
      <header>
        <h2 title={title}>{title}</h2>
        <a className="plain" href={tasksLink(view)} title={`${texts.close} (Esc)`}>
          {texts.close}
        </a>
      </header>
      <TaskDetails {...props} />
    </aside>
  );
}

/** What there is to say about a task, and to change. Every change is saved at once. */
export function TaskDetails(props: Props) {
  const { task, request, projects, view, actions } = props;
  const { texts, nameDue } = useTaskTexts();
  const language = useLanguage();
  const go = useGo();
  /** Counts how often to begin the fields again with what is saved */
  const [refused, setRefused] = useState(0);
  const { asker, doneAt, source, help } = task;
  return (
    <div className="scroll">
      {!doneAt && (request ? <HelpedTask {...props} request={request} /> : <GiveTask {...props} />)}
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
      {doneAt && help?.reply && (
        <section>
          <h2>{texts.helper.reply(asker)}</h2>
          <blockquote className="source">{help.reply}</blockquote>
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
              if (await actions.remove(task)) go(tasksLink(view));
            }}
          >
            {texts.delete}
          </button>
        )}
      </div>
    </div>
  );
}
