import { useState, type ReactNode } from "react";
import type { Project } from "../shared/projects.ts";
import type { TaskDraft } from "../shared/tasks.ts";
import { durationsWith, useTaskTexts } from "./taskTexts.ts";
import { asText, TextControl } from "./TextControl.tsx";

/** While a year is being typed, a date field passes on years such as 0020. */
const FIRST_DAY = "2000-01-01";

type Props = {
  draft: TaskDraft;
  projects: Project[];
  /** Also the days on which it can and will be done */
  complete?: boolean;
  /** Gets what the user types as it is, before they leave the field. */
  onType?: (change: Partial<TaskDraft>) => void;
  onChange: (change: Partial<TaskDraft>) => Promise<void>;
};

/** Everything that can be said about a task. Each change counts at once. */
export function TaskFields({ draft, projects, complete, onType, onChange }: Props) {
  const { texts, nameDuration } = useTaskTexts();
  const choices = projects.filter(({ id, state }) => state !== "archived" || id === draft.project);
  const names = texts.fields;
  const { title, asker, due, dueTime, minutes, day, start, project } = draft;

  const field = (name: keyof typeof names, control: ReactNode, wide = false) => (
    <label className={wide ? "wide-field" : undefined}>
      <small>{names[name]}</small>
      {control}
    </label>
  );
  const text = (name: "title" | "asker", value: string) => (
    <TextControl
      label={names[name]}
      value={value}
      format={asText}
      placeholder={name === "asker" ? texts.self : undefined}
      onType={onType && ((text) => onType({ [name]: text }))}
      onChange={(value) => onChange({ [name]: value ?? "" })}
    />
  );
  const date = (name: "due" | "day" | "start", value: string | null) => (
    <MomentField
      type="date"
      label={names[name]}
      value={value}
      onChange={(value) => {
        // Without a day, a time says nothing.
        const change = name === "due" && !value ? { dueTime: null } : {};
        void onChange({ ...change, [name]: value });
      }}
    />
  );

  return (
    <div className="task-fields">
      {field("title", text("title", title), true)}
      {field("asker", text("asker", asker))}
      {field("due", date("due", due))}
      {due &&
        field(
          "dueTime",
          <MomentField
            type="time"
            label={names.dueTime}
            value={dueTime}
            onChange={(dueTime) => void onChange({ dueTime })}
          />,
        )}
      {field(
        "minutes",
        <select
          aria-label={names.minutes}
          value={minutes}
          onChange={({ target }) => void onChange({ minutes: Number(target.value) })}
        >
          {durationsWith(minutes).map((each) => (
            <option key={each} value={each}>
              {nameDuration(each)}
            </option>
          ))}
        </select>,
      )}
      {complete && field("day", date("day", day))}
      {complete && field("start", date("start", start))}
      {choices.length > 0 &&
        field(
          "project",
          <select
            aria-label={names.project}
            value={project ?? ""}
            onChange={({ target }) => void onChange({ project: target.value || null })}
          >
            <option value="">{texts.noProject}</option>
            {choices.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>,
        )}
    </div>
  );
}

type MomentProps = {
  type: "date" | "time";
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
};

/** A day or a time. What is being typed stays until it has been saved. */
function MomentField({ type, label, value, onChange }: MomentProps) {
  const [{ typed, saved }, setState] = useState({ typed: value ?? "", saved: value });
  // Not in an effect, because the field would show the old value for a moment then.
  if (saved !== value) setState({ typed: value ?? "", saved: value });
  return (
    <input
      type={type}
      aria-label={label}
      value={typed}
      onChange={({ target: { value } }) => {
        setState({ typed: value, saved });
        if (type === "time" || !value || value >= FIRST_DAY) onChange(value || null);
      }}
    />
  );
}

/** A message, with the parts marked that something was read from */
export function MarkedText({ text, marks }: { text: string; marks: string[] }) {
  let parts: ReactNode[] = [text];
  for (const mark of marks) {
    parts = parts.flatMap((part) => {
      const at = typeof part === "string" ? part.indexOf(mark) : -1;
      if (at < 0) return [part];
      const [before, after] = [
        (part as string).slice(0, at),
        (part as string).slice(at + mark.length),
      ];
      return [before, <mark key={mark}>{mark}</mark>, after];
    });
  }
  return <blockquote className="source">{parts}</blockquote>;
}
