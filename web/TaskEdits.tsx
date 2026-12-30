import { useState } from "react";
import { toTime } from "../shared/days.ts";
import { isSameTask, type PlannedAt, type Task, type TaskEdit } from "../shared/tasks.ts";
import { undoTaskEdit } from "./api.ts";
import { tasksLink } from "./place.ts";
import { useTaskTexts, type TaskTexts } from "./taskTexts.ts";

type Props = {
  edits: TaskEdit[];
  /** As they are now. Not set until the app knows how they are after the changes */
  tasks?: Task[];
  onChange: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** What tsukibito has changed about the user's tasks, in the conversation. Each change can be undone. */
export function TaskEdits({ edits, tasks, onChange, onError }: Props) {
  return (
    <ul className="edits">
      {edits.map((edit) => {
        const { id } = (edit.after ?? edit.before)!;
        const now = tasks && (tasks.find((task) => task.id === id) ?? null);
        return <Edit key={id} edit={edit} now={now} onChange={onChange} onError={onError} />;
      })}
    </ul>
  );
}

type EditProps = Pick<Props, "onChange" | "onError"> & { edit: TaskEdit; now?: Task | null };

function Edit({ edit, now, onChange, onError }: EditProps) {
  const taskTexts = useTaskTexts();
  const { texts } = taskTexts;
  const [copied, setCopied] = useState(false);
  const { before, after } = edit;
  const { id, title } = (after ?? before)!;
  const isUndone = now !== undefined && isSameTask(now, before);
  const message = after && !isUndone && messageFor(before, after, taskTexts);

  const undo = () => undoTaskEdit(edit).then(onChange).catch(onError);
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => setCopied(true), onError);

  return (
    <li>
      <p>
        <span className="small dim">{isUndone ? texts.edits.undone : texts.edits[kindOf(edit)]}</span>{" "}
        {now ? <a href={tasksLink("list", id)}>{title}</a> : <b>{title}</b>}
      </p>
      {!isUndone && (
        <p className="small facts">
          {factsOf(edit, taskTexts).map(({ was, is }) => (
            <span key={is}>
              {was && (
                <>
                  <s>{was}</s> →{" "}
                </>
              )}
              {is}
            </span>
          ))}
        </p>
      )}
      <p className="small">
        {now !== undefined && !isUndone && isSameTask(now, after) && (
          <button type="button" className="plain" onClick={() => void undo()}>
            {texts.undo}
          </button>
        )}
        {message && (
          <button type="button" className="plain" onClick={() => void copy(message.text)}>
            {copied ? texts.copied : message.label}
          </button>
        )}
      </p>
    </li>
  );
}

function kindOf({ before, after }: TaskEdit): "added" | "changed" | "finished" | "reopened" | "deleted" {
  if (!before) return "added";
  if (!after) return "deleted";
  if (!before.doneAt === !after.doneAt) return "changed";
  return after.doneAt ? "finished" : "reopened";
}

/** What is different now, with what it was before if that says something */
function factsOf({ before, after, planned }: TaskEdit, taskTexts: TaskTexts): { was?: string; is: string }[] {
  const { texts, nameDay, nameDue, nameDuration } = taskTexts;
  // Nothing about it matters any more.
  if (!after || after.doneAt) return [];
  const read = (task: Task, begin: PlannedAt | null) => [
    task.title,
    task.asker || texts.self,
    nameDue(task),
    nameDuration(task.minutes),
    begin ? texts.edits.planned(nameDay(begin.day), toTime(begin.at)) : texts.unplanned,
  ];
  // The title stands above.
  if (!before) return read(after, planned.after).slice(1).map((is) => ({ is }));
  const [old, now] = [read(before, planned.before), read(after, planned.after)];
  return now.flatMap((is, at) => (is === old[at] ? [] : [{ was: old[at], is }]));
}

/** What whoever asked should know now */
function messageFor(
  before: Task | null,
  { asker, title, due, doneAt }: Task,
  { texts, fullDay }: TaskTexts,
): { label: string; text: string } | null {
  if (!asker) return null;
  if (doneAt) return { label: texts.tell(asker), text: texts.tellText(asker, title) };
  if (!before?.due || !due || due <= before.due) return null;
  return { label: texts.askForTime(asker), text: texts.askForTimeText(asker, title, fullDay(due)) };
}
