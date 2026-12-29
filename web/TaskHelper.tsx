import { useState } from "react";
import type { ChatSummary, Expert } from "../shared/chat.ts";
import type { Project } from "../shared/projects.ts";
import type { Task, TaskHelper, TaskMode } from "../shared/tasks.ts";
import { Face } from "./Face.tsx";
import { useTexts } from "./language.ts";
import { usePeople } from "./people.ts";
import { chatLink } from "./place.ts";
import { describeProgress } from "./requests.ts";
import { StateChip } from "./State.tsx";
import { useSaveOnLeave } from "./useSaveOnLeave.ts";
import type { TaskActions } from "./useTaskActions.tsx";

type GiveProps = {
  task: Task;
  /** The expert whose field fits the task */
  helper?: TaskHelper;
  experts: Expert[];
  modes: Record<string, TaskMode>;
  projects: Project[];
  actions: TaskActions;
};

/** Gives a task to an expert, usually to the one whose field it fits. */
export function GiveTask({ task, helper, experts, modes, projects, actions }: GiveProps) {
  const texts = useTexts().tasks.helper;
  const people = usePeople();
  const [chosen, setChosen] = useState<string>();
  const members = projects.find(({ id }) => id === task.project)?.experts ?? [];
  const able = experts.filter(({ id, problem }) => {
    return !problem && modes[id] !== "never" && (members.length === 0 || members.includes(id));
  });
  if (able.length === 0) return null;

  const expert = chosen ?? helper?.expert ?? "";
  return (
    <section className="task-help">
      <h2>{texts.title}</h2>
      <p>
        {helper && texts.fits(people(helper.expert).name)} {texts.hint(task.asker)}
      </p>
      <div className="choices">
        <select
          aria-label={texts.expert}
          value={expert}
          onChange={({ target }) => setChosen(target.value)}
        >
          <option value="">{texts.choose}</option>
          {able.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <button type="button" disabled={!expert} onClick={() => void actions.give(task, expert)}>
          {texts.give}
        </button>
      </div>
    </section>
  );
}

type WorkProps = { task: Task; request: ChatSummary; projects: Project[]; actions: TaskActions };

/** How far the expert is with a task, and the message that it has written. Only the user sends it. */
export function HelpedTask({ task, request, projects, actions }: WorkProps) {
  const allTexts = useTexts();
  const texts = allTexts.tasks.helper;
  const people = usePeople();
  const { expert, state } = request.request!;
  const { shape, name } = people(expert);
  const { reply } = task.help!;
  /** `sent` is what was saved here last */
  const [{ text, seen, sent }, setState] = useState({ text: reply, seen: reply, sent: reply });
  // The expert can write a new message at any time. What was saved here comes back only after a
  // moment, in which the user may have gone on.
  if (seen !== reply) setState({ text: reply === sent ? text : reply, seen: reply, sent });
  const leaving = useSaveOnLeave(() => {
    if (text === seen) return;
    setState({ text, seen, sent: text });
    void actions.change(task, { reply: text });
  });

  return (
    <section className="task-help">
      <div className="helper">
        <Face shape={shape} state={state} />
        <h2>{name}</h2>
        <StateChip state={state} />
      </div>
      <p>
        {describeProgress(request, name, projects, allTexts)}{" "}
        <a href={chatLink(request.id)}>{texts.open}</a>
      </p>
      {text !== undefined && (
        <label className="reply">
          <small>{texts.reply(task.asker)}</small>
          <textarea
            value={text}
            onChange={({ target }) => setState({ text: target.value, seen, sent })}
            {...leaving}
          />
        </label>
      )}
      <div className="choices">
        {text !== undefined && (
          <button
            type="button"
            className="main"
            onClick={() => void actions.copyAndFinish(task, text)}
          >
            {texts.copyAndFinish}
          </button>
        )}
        <button type="button" className="plain" onClick={() => void actions.takeBack(task, text)}>
          {texts.takeBack}
        </button>
      </div>
    </section>
  );
}
