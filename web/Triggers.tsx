import { useState, type FormEvent } from "react";
import type { ChatSummary, Expert, ModelOption } from "../shared/chat.ts";
import { explain } from "../shared/problems.ts";
import type { Trigger, TriggerDraft } from "../shared/triggers.ts";
import { deleteTrigger, pauseTriggers, runTrigger, saveTrigger } from "./api.ts";
import { expertName, formatDate, StateBadge } from "./ChatList.tsx";
import { EffortPicker, offeredEfforts } from "./EffortPicker.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { chatLink } from "./place.ts";
import { describeTrigger, weekdayNames } from "./triggerTexts.ts";
import type { Overview } from "./useOverview.ts";

type Props = {
  overview: Overview;
  models: ModelOption[];
  onChange: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** The automatic work of all experts */
export function TriggersPage(props: Props) {
  const texts = useTexts().triggers;
  const { overview, onChange, onError } = props;
  const { paused, triggers } = overview.triggers;
  return (
    <main>
      <div className="page">
        <h2>{texts.title}</h2>
        <p>{texts.intro}</p>
        <div className="choices">
          {triggers.length > 0 && (
            <button
              type="button"
              className={paused ? undefined : "quiet"}
              onClick={() => void pauseTriggers(!paused).then(onChange).catch(onError)}
            >
              {paused ? texts.resume : texts.pause}
            </button>
          )}
          <NotificationButton />
        </div>
        <TriggerList {...props} />
      </div>
    </main>
  );
}

/** Browsers show their question only after a click. */
function NotificationButton() {
  const texts = useTexts().triggers;
  const [permission, setPermission] = useState(() =>
    "Notification" in window ? Notification.permission : "granted",
  );
  if (permission === "granted") return null;
  if (permission === "denied") return <small>{texts.notifyDenied}</small>;
  return (
    <button
      type="button"
      className="quiet"
      onClick={() => void Notification.requestPermission().then(setPermission)}
    >
      {texts.notify}
    </button>
  );
}

/** The automatic work of one expert, or of all of them */
export function TriggerList(props: Props & { expert?: Expert }) {
  const { overview, models, expert, onChange, onError } = props;
  const texts = useTexts().triggers;
  const { chats, experts, triggers: all } = overview;
  /** The id of the one that is being changed, or "new" */
  const [editing, setEditing] = useState<string | null>(null);
  const shown = all.triggers.filter((trigger) => !expert || trigger.expert === expert.id);
  const choices = expert ? [expert] : experts.filter(({ problem }) => !problem);

  /** Returns whether it worked. */
  async function change(action: Promise<void>): Promise<boolean> {
    try {
      await action;
      await onChange();
      return true;
    } catch (error) {
      onError(error);
      return false;
    }
  }

  const form = (trigger?: Trigger) => (
    <TriggerForm
      experts={choices}
      models={models}
      trigger={trigger}
      onCancel={() => setEditing(null)}
      onSave={async (draft) => {
        const saved = await change(saveTrigger(draft, trigger?.enabled ?? true, trigger?.id));
        if (saved) setEditing(null);
      }}
    />
  );

  return (
    <section className="triggers" aria-label={texts.title}>
      {all.paused && shown.length > 0 && <p className="notice">{texts.paused}</p>}
      {!expert && shown.length === 0 && <p className="none">{texts.none}</p>}
      {shown.map((trigger) =>
        editing === trigger.id ? (
          <div key={trigger.id}>{form(trigger)}</div>
        ) : (
          <TriggerCard
            key={trigger.id}
            trigger={trigger}
            expert={expert ? undefined : expertName(experts, trigger.expert)}
            lastChat={chats.find(({ id }) => id === trigger.lastRun?.chatId)}
            onChange={change}
            onEdit={() => setEditing(trigger.id)}
          />
        ),
      )}
      {editing === "new"
        ? form()
        : choices.length > 0 && (
            <button type="button" className="quiet" onClick={() => setEditing("new")}>
              {texts.add}
            </button>
          )}
    </section>
  );
}

type CardProps = {
  trigger: Trigger;
  /** Name of the expert, if the list has several */
  expert?: string;
  /** The conversation of the last run, if it still exists */
  lastChat?: ChatSummary;
  onChange: (action: Promise<void>) => Promise<boolean>;
  onEdit: () => void;
};

function TriggerCard({ trigger, expert, lastChat, onChange, onEdit }: CardProps) {
  const allTexts = useTexts();
  const texts = allTexts.triggers;
  const language = useLanguage();
  const [deleting, setDeleting] = useState(false);
  const { id, title, enabled, running, nextRun, lastRun, problem } = trigger;
  const reason = problem ?? lastRun?.problem;

  return (
    <div className="trigger">
      <div className="heading-line">
        <strong>{expert ? `${expert}: ${title}` : title}</strong>
        <label>
          <input
            type="checkbox"
            checked={enabled}
            onChange={() => void onChange(saveTrigger(draftOf(trigger), !enabled, id))}
          />
          {texts.enabled}
        </label>
      </div>
      {describeTrigger(trigger, allTexts, language).map((line) => (
        <span key={line} className="line">
          {line}
        </span>
      ))}
      <span className="line">
        {lastChat && <StateBadge state={lastChat.request!.state} />}
        {nextRun && texts.next(formatTime(nextRun, language))}
        {nextRun && lastRun && " · "}
        {lastRun &&
          (lastChat ? (
            <a href={chatLink(lastChat.id)}>{texts.last(formatDate(lastRun.at, language))}</a>
          ) : (
            texts.last(formatDate(lastRun.at, language))
          ))}
      </span>
      {reason && <p className="notice">{explain(allTexts, reason)}</p>}
      <div className="choices">
        {deleting ? (
          <>
            <span>{allTexts.chats.deleteWarning}</span>
            <button type="button" onClick={() => void onChange(deleteTrigger(id))}>
              {allTexts.chats.confirmDelete}
            </button>
            <button type="button" className="quiet" onClick={() => setDeleting(false)}>
              {allTexts.chats.cancel}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="quiet"
              disabled={running}
              onClick={() => void onChange(runTrigger(id))}
            >
              {texts.runNow}
            </button>
            <button type="button" className="quiet" onClick={onEdit}>
              {texts.edit}
            </button>
            <button type="button" className="quiet" onClick={() => setDeleting(true)}>
              {allTexts.chats.confirmDelete}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

type FormProps = {
  experts: Expert[];
  models: ModelOption[];
  /** The one to change. A new one if not given */
  trigger?: Trigger;
  onSave: (draft: TriggerDraft) => Promise<void>;
  onCancel: () => void;
};

const NEW: Omit<TriggerDraft, "expert"> = {
  title: "",
  message: "",
  when: { kind: "schedule", time: "09:00", days: [] },
  maxTokens: 200_000,
  maxRunsPerDay: 3,
};

function TriggerForm({ experts, models, trigger, onSave, onCancel }: FormProps) {
  const allTexts = useTexts();
  const texts = allTexts.triggers;
  const language = useLanguage();
  const [draft, setDraft] = useState<TriggerDraft>(
    trigger ? draftOf(trigger) : { ...NEW, expert: experts[0]!.id },
  );
  const { when } = draft;
  const change = (changed: Partial<TriggerDraft>) => setDraft({ ...draft, ...changed });

  function submit(event: FormEvent) {
    event.preventDefault();
    void onSave(draft);
  }

  return (
    <form className="settings trigger" onSubmit={submit}>
      {experts.length > 1 && (
        <label>
          {texts.expert}
          <select value={draft.expert} onChange={(event) => change({ expert: event.target.value })}>
            {experts.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        {texts.name}
        <input
          required
          value={draft.title}
          onChange={(event) => change({ title: event.target.value })}
        />
      </label>
      <label>
        {texts.message}
        <textarea
          required
          rows={3}
          value={draft.message}
          onChange={(event) => change({ message: event.target.value })}
        />
      </label>
      <label>
        {texts.when}
        <select
          value={when.kind}
          onChange={(event) =>
            change({
              when: event.target.value === "files" ? { kind: "files", path: "" } : NEW.when,
            })
          }
        >
          <option value="schedule">{texts.atTime}</option>
          <option value="files">{texts.onFiles}</option>
        </select>
      </label>
      {when.kind === "files" ? (
        <label>
          {texts.path}
          <input
            required
            value={when.path}
            onChange={(event) => change({ when: { ...when, path: event.target.value } })}
          />
          <small>{texts.pathHint}</small>
        </label>
      ) : (
        <>
          <label>
            {texts.time}
            <input
              type="time"
              required
              value={when.time}
              onChange={(event) => change({ when: { ...when, time: event.target.value } })}
            />
          </label>
          <div className="days" role="group" aria-label={texts.days}>
            <span>{texts.days}</span>
            {weekdayNames(language).map((name, day) => (
              <label key={day}>
                <input
                  type="checkbox"
                  checked={when.days.includes(day)}
                  onChange={({ target }) => {
                    const others = when.days.filter((other) => other !== day);
                    change({ when: { ...when, days: target.checked ? [...others, day] : others } });
                  }}
                />
                {name}
              </label>
            ))}
          </div>
        </>
      )}
      <EffortPicker
        offered={offeredEfforts(models, experts.find(({ id }) => id === draft.expert)?.model ?? null)}
        value={draft.effort ?? null}
        noneLabel={texts.usualEffort}
        onChange={(effort) => change({ effort: effort ?? undefined })}
      />
      <label>
        {texts.maxTokens}
        <input
          type="number"
          required
          min={1000}
          value={draft.maxTokens || ""}
          onChange={(event) => change({ maxTokens: event.target.valueAsNumber })}
        />
      </label>
      <label>
        {texts.maxRunsPerDay}
        <input
          type="number"
          required
          min={1}
          max={100}
          value={draft.maxRunsPerDay || ""}
          onChange={(event) => change({ maxRunsPerDay: event.target.valueAsNumber })}
        />
      </label>
      <div className="choices">
        <button type="submit">{texts.save}</button>
        <button type="button" className="quiet" onClick={onCancel}>
          {allTexts.chats.cancel}
        </button>
      </div>
    </form>
  );
}

function draftOf(trigger: Trigger): TriggerDraft {
  const { expert, title, message, when, effort, maxTokens, maxRunsPerDay } = trigger;
  return { expert, title, message, when, effort, maxTokens, maxRunsPerDay };
}

function formatTime(iso: string, language: string): string {
  return new Date(iso).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" });
}
