import { useEffect, useId, useMemo, useRef, useState } from "react";
import { addDays, mondayOf } from "../shared/days.ts";
import { makePlan } from "../shared/plan.ts";
import type { Project } from "../shared/projects.ts";
import { readMessage } from "../shared/readMessage.ts";
import type { Task, TaskDraft, TaskHelper } from "../shared/tasks.ts";
import { findHelper } from "./api.ts";
import { usePeople } from "./people.ts";
import { MarkedText, TaskFields } from "./TaskFields.tsx";
import { useTaskTexts } from "./taskTexts.ts";
import type { Board } from "./useBoard.ts";

const USUAL_MINUTES = 60;
const MAX_SOURCE_LENGTH = 20_000;
const FRIDAY = 4;

type Props = {
  board: Board;
  projects: Project[];
  /** Return whether it worked. */
  onAdd: (draft: TaskDraft, helper: TaskHelper | null) => Promise<boolean>;
  onChangeDue: (
    task: Task,
    change: Pick<TaskDraft, "due" | "dueTime" | "source">,
  ) => Promise<boolean>;
};

/** Makes a task out of a message that the user pastes or types. */
export function TaskIntake({ board, projects, onAdd, onChangeDue }: Props) {
  const { texts, fullDay, nameDue, nameDuration, nameDay } = useTaskTexts();
  const { open, situation, today, plan } = board;
  const [text, setText] = useState("");
  /** What the user has corrected */
  const [changes, setChanges] = useState<Partial<TaskDraft>>({});
  /** The id of the task whose due date the message changes */
  const [changed, setChanged] = useState("");
  /** Who could do it */
  const [helper, setHelper] = useState<TaskHelper | null>(null);
  /** Whether the user wants that. undefined as long as they haven't said so */
  const [wanted, setWanted] = useState<boolean>();
  const people = usePeople();
  const input = useRef<HTMLTextAreaElement>(null);
  const heading = useId();

  // A message can be pasted anywhere on the page.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if ((event.target as Element).closest?.("input, textarea, select")) return;
      const pasted = event.clipboardData?.getData("text/plain");
      if (!pasted?.trim()) return;
      event.preventDefault();
      // What is there already isn't in the plan yet, so it must not get lost.
      setText((text) => (text.trim() ? `${text}\n\n${pasted}` : pasted));
      input.current?.focus();
    };
    addEventListener("paste", onPaste);
    return () => removeEventListener("paste", onPaste);
  }, []);

  const reading = useMemo(
    () => (text.trim() ? readMessage(text, situation.now, situation.meetings) : null),
    [text, situation],
  );
  const draft: TaskDraft | null = reading && {
    title: reading.title,
    asker: reading.asker,
    due: reading.due,
    dueTime: reading.dueTime,
    minutes: USUAL_MINUTES,
    start: null,
    day: null,
    project: null,
    source: text.trim().slice(0, MAX_SOURCE_LENGTH),
    ...changes,
  };
  const known = draft?.asker ? open.filter(({ asker }) => asker === draft.asker) : [];
  const target = known.find(({ id }) => id === changed);

  /** How much more time would be missing with the new task */
  const shortage = useMemo(() => {
    if (!draft || target) return null;
    const added = { ...draft, id: "", createdAt: "", doneAt: null };
    const { shortage } = makePlan([...open, added], situation);
    return shortage && shortage.minutes > (plan.shortage?.minutes ?? 0) ? shortage : null;
  }, [JSON.stringify(draft), target, board]);

  const isNew = draft !== null && draft.title !== "" && !target;
  const { title, source, project, start } = draft ?? {};
  useEffect(() => {
    if (!isNew) return setHelper(null);
    let isCurrent = true;
    const show = (found: TaskHelper | null) => {
      if (isCurrent) setHelper(found);
    };
    findHelper(draft).then(show, () => show(null));
    return () => void (isCurrent = false);
  }, [isNew, title, source, project, start]);

  // A field that loses the focus and the next one can report changes at the same moment.
  const change = (part: Partial<TaskDraft>) => setChanges((all) => ({ ...all, ...part }));

  function clear() {
    setText("");
    setChanges({});
    setChanged("");
    setWanted(undefined);
  }

  /** The expert who begins with the task, by the choice of the user or by itself */
  async function chooseHelper(draft: TaskDraft): Promise<TaskHelper | null> {
    if (wanted === false) return null;
    if (wanted) return helper && { ...helper, starts: false };
    // The user can be faster than the answer to the last change.
    const found = await findHelper(draft).catch(() => null);
    return found?.starts ? found : null;
  }

  /** The user can go on with the next message at once, and a second Enter doesn't add this one again. */
  async function submit() {
    if (!draft || !(target ? draft.due : draft.title)) return;
    clear();
    if (await save(draft)) return;
    setText((next) => (next.trim() ? `${text}\n\n${next}` : text));
    setChanges((next) => ({ ...changes, ...next }));
    setChanged((next) => next || changed);
    setWanted((next) => next ?? wanted);
  }

  /** Returns whether it worked. */
  async function save(draft: TaskDraft): Promise<boolean> {
    if (!target) return onAdd(draft, await chooseHelper(draft));
    const source = [target.source, draft.source].filter(Boolean).join("\n\n");
    const { due, dueTime } = draft;
    return onChangeDue(target, { due, dueTime, source: source.slice(-MAX_SOURCE_LENGTH) });
  }

  function renderDueChoices() {
    const friday = addDays(mondayOf(today), FRIDAY);
    const usual = [today, addDays(today, 1), ...(friday > today ? [friday] : [])];
    const days = [...new Set([...reading!.maybe, ...usual])];
    return (
      <div className="ask-due">
        <p>{texts.noDueFound}</p>
        {days.map((day) => (
          <button key={day} type="button" title={fullDay(day)} onClick={() => change({ due: day })}>
            {texts.until(nameDay(day), null)}
          </button>
        ))}
      </div>
    );
  }

  function renderHelper({ expert, starts }: TaskHelper) {
    const { name } = people(expert);
    const begins = wanted ?? starts;
    return (
      <div className="helper-choice">
        <p>{begins ? texts.helper.begins(name) : texts.helper.canDo(name)}</p>
        <button type="button" onClick={() => setWanted(!begins)}>
          {begins ? texts.helper.notNow : texts.helper.letDo(name)}
        </button>
      </div>
    );
  }

  return (
    <form
      className="intake"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="entry">
        <textarea
          ref={input}
          rows={1}
          aria-label={texts.intake}
          placeholder={texts.intake}
          value={text}
          onChange={({ target }) => setText(target.value)}
          onKeyDown={(event) => {
            // Enter that confirms IME input must not add it. In Safari isComposing is false then.
            const composing = event.nativeEvent.isComposing || event.keyCode === 229;
            if (event.key !== "Enter" || event.shiftKey || composing) return;
            event.preventDefault();
            void submit();
          }}
        />
      </div>
      {draft && (
        <section className="task-draft" aria-labelledby={heading}>
          <h2 id={heading}>{texts.draft}</h2>
          {reading!.marks.length > 0 && <MarkedText text={draft.source} marks={reading!.marks} />}
          {known.length > 0 && (
            <label>
              <small>{texts.changeOrNew}</small>
              <select
                aria-label={texts.changeOrNew}
                value={changed}
                onChange={({ target }) => setChanged(target.value)}
              >
                <option value="">{texts.isNew}</option>
                {known.map(({ id, title }) => (
                  <option key={id} value={id}>
                    {texts.isChange(title)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {target ? (
            <p>{nameDue(draft)}</p>
          ) : (
            <TaskFields draft={draft} projects={projects} onChange={async (part) => change(part)} />
          )}
          {!draft.due && renderDueChoices()}
          {reading!.meeting && draft.dueTime === reading!.dueTime && draft.due === reading!.due && (
            <p className="small dim">{texts.inTimeFor(reading!.meeting)}</p>
          )}
          {shortage && (
            <p className="notice">
              {texts.wouldMiss(nameDuration(shortage.minutes), nameDue(shortage))}
            </p>
          )}
          {helper && renderHelper(helper)}
          <div className="choices">
            <button type="submit" className="main" disabled={target ? !draft.due : !draft.title}>
              {target ? texts.applyChange : texts.add}
            </button>
            <button type="button" className="plain" onClick={clear}>
              {texts.discard}
            </button>
          </div>
        </section>
      )}
    </form>
  );
}
