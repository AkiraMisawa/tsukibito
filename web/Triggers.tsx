import { lazy, Suspense, useMemo, useState, type FormEvent, type ReactNode } from "react";
import type { ChatSummary, Expert, ModelOption } from "../shared/chat.ts";
import { explain } from "../shared/problems.ts";
import type { Project } from "../shared/projects.ts";
import type { Trigger, TriggerDraft } from "../shared/triggers.ts";
import type { PricedUsage } from "../shared/usage.ts";
import { AllowNotifications } from "./AllowNotifications.tsx";
import { deleteTrigger, pauseTriggers, runTrigger, saveTrigger } from "./api.ts";
import { formatMoment } from "./dates.ts";
import { EffortPicker, offeredEfforts } from "./EffortPicker.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { PageMain } from "./PageMain.tsx";
import { expertsIn, usePeople } from "./people.ts";
import { chatLink, pageLink, projectLink } from "./place.ts";
import type { RequestColumn } from "./RequestGrid.tsx";
import { describeLimits, describeStart } from "./triggerTexts.ts";
import { useUnfinished, type Unfinished } from "./unfinished.ts";
import { spent } from "./usageTable.ts";
import type { Overview } from "./useOverview.ts";
import { Weekdays } from "./Weekdays.tsx";

const RequestGrid = lazy(() => import("./RequestGrid.tsx"));

const MAX_RECENT_RUNS = 50;
const COLUMNS: RequestColumn[] = ["updatedAt", "expert", "title", "conclusion", "state", "tokens"];
const COLUMNS_OF_ONE = COLUMNS.filter((name) => name !== "expert");

type Props = {
  overview: Overview;
  /** Only the work of this expert */
  expert?: Expert;
  models: ModelOption[];
  /** What was used in this month */
  usage: PricedUsage[];
  onChange: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** What the experts start by themselves, and how it went */
export function TriggersPage({ overview, expert, models, usage, onChange, onError }: Props) {
  const texts = useTexts().triggers;
  const { chats, experts, triggers: all } = overview;
  const { paused } = all;
  const added = useAdded(expert?.id ?? "all");
  const shown = all.triggers.filter((trigger) => !expert || trigger.expert === expert.id);
  const choices = (expert ? [expert] : experts).filter(({ problem }) => !problem);
  const runs = useMemo(
    () =>
      chats
        .filter(({ request }) => request?.trigger && (!expert || request.expert === expert.id))
        .slice(0, MAX_RECENT_RUNS),
    [chats, expert],
  );
  const tokens = useMemo(() => {
    const byChat = Map.groupBy(usage, ({ chatId }) => chatId);
    return new Map([...byChat].map(([id, records]) => [id, spent(records).tokens]));
  }, [usage]);

  return (
    <PageMain>
      <section className="column wide" aria-label={texts.title}>
        <div className="lead">
          <div className="dim small">
            <p>{texts.intro}</p>
          </div>
          <div className="choices">
            {!expert && all.triggers.length > 0 && (
              <button
                type="button"
                className={paused ? "main" : undefined}
                onClick={() => void pauseTriggers(!paused).then(onChange).catch(onError)}
              >
                {paused ? texts.resume : texts.pause}
              </button>
            )}
            <AllowNotifications />
            {choices.length > 0 && !added.value && (
              <>
                <button type="button" onClick={() => added.set({})}>
                  {texts.add}
                </button>
                <a className="button" href={pageLink("new-trigger")}>
                  {texts.ask}
                </a>
              </>
            )}
          </div>
        </div>
        {paused && shown.length > 0 && <p className="notice">{texts.paused}</p>}
        <TriggerList
          {...{ overview, models, added, onChange, onError }}
          triggers={shown}
          experts={choices}
        />
        {runs.length > 0 && (
          <>
            <h2>{texts.recent}</h2>
            <Suspense>
              <RequestGrid
                label={texts.recent}
                chats={runs}
                columns={expert ? COLUMNS_OF_ONE : COLUMNS}
                tokens={tokens}
                maxRows={MAX_RECENT_RUNS}
              />
            </Suspense>
          </>
        )}
      </section>
    </PageMain>
  );
}

type ProjectProps = Omit<Props, "expert" | "usage"> & { project: Project };

/** The same for a project, beside its conversation. Its runs are among its requests */
export function ProjectTriggers({ project, overview, ...rest }: ProjectProps) {
  const texts = useTexts();
  const added = useAdded(project.id);
  const { triggers } = overview.triggers;
  const choices = expertsIn(project, overview.experts);
  return (
    <section>
      <p className="dim small">{texts.project.triggersHint}</p>
      {overview.triggers.paused && <p className="notice">{texts.triggers.paused}</p>}
      <TriggerList
        {...{ project, overview, added }}
        {...rest}
        triggers={triggers.filter((trigger) => trigger.project === project.id)}
        experts={choices}
      />
      {choices.length > 0 && !added.value && (
        <button type="button" onClick={() => added.set({})}>
          {texts.triggers.add}
        </button>
      )}
    </section>
  );
}

/** What the user has changed in a form. null while it is closed */
type Changes = Unfinished<Partial<TriggerDraft> | null>;

/** The form for a new one, which each page has for itself */
const useAdded = (page: string): Changes =>
  useUnfinished<Partial<TriggerDraft> | null>(`${page} new trigger`, null, { lasting: true });

type ListProps = Omit<Props, "expert" | "usage"> & {
  triggers: Trigger[];
  /** Those who can be chosen */
  experts: Expert[];
  /** The one that new ones belong to */
  project?: Project;
  /** The new one */
  added: Changes;
};

function TriggerList(props: ListProps) {
  const { overview, triggers, experts, project, models, added, onChange, onError } = props;
  const { none } = useTexts().triggers;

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

  const form = (start: TriggerDraft, changes: Changes, trigger?: Trigger) => (
    <TriggerForm
      {...{ experts, models, start, changes }}
      onSave={async (draft) => {
        if (await change(saveTrigger(draft, trigger?.enabled ?? true, trigger?.id))) changes.finish();
      }}
    />
  );
  const [first] = experts;

  return (
    <>
      {/* After a restart, the form is there before the experts. */}
      {added.value && first && form({ ...NEW, expert: first.id, project: project?.id }, added)}
      {triggers.length === 0 && !added.value && <p className="dim">{none}</p>}
      <ul className="triggers">
        {triggers.map((trigger) => (
          <TriggerItem
            key={trigger.id}
            trigger={trigger}
            project={project ? undefined : overview.projects.find(({ id }) => id === trigger.project)}
            lastChat={overview.chats.find(({ id }) => id === trigger.lastRun?.chatId)}
            onChange={change}
            renderForm={(changes) => form(draftOf(trigger), changes, trigger)}
          />
        ))}
      </ul>
    </>
  );
}

type ItemProps = Omit<RowProps, "onEdit"> & { renderForm: (changes: Changes) => ReactNode };

/** One of them, or the form to change it */
function TriggerItem({ renderForm, ...rest }: ItemProps) {
  const { trigger } = rest;
  const options = { original: draftOf(trigger) };
  const changes = useUnfinished<Partial<TriggerDraft> | null>(`${trigger.id} changed`, null, options);
  return (
    <li>{changes.value ? renderForm(changes) : <TriggerRow {...rest} onEdit={() => changes.set({})} />}</li>
  );
}

type RowProps = {
  trigger: Trigger;
  /** The one that it belongs to, if that isn't clear already */
  project?: Project;
  /** The conversation of the last run, if it still exists */
  lastChat?: ChatSummary;
  onChange: (action: Promise<void>) => Promise<boolean>;
  onEdit: () => void;
};

function TriggerRow({ trigger, project, lastChat, onChange, onEdit }: RowProps) {
  const allTexts = useTexts();
  const texts = allTexts.triggers;
  const language = useLanguage();
  const { name } = usePeople()(trigger.expert);
  const [deleting, setDeleting] = useState(false);
  const { id, title, enabled, running, nextRun, lastRun, problem } = trigger;
  const reason = problem ?? lastRun?.problem;
  const { state, conclusion } = lastChat?.request ?? {};
  const last = [
    lastRun ? formatMoment(lastRun.at, language) : texts.never,
    conclusion ?? (state && allTexts.states[state]),
  ].join(" ");

  return (
    <div className={enabled ? "trigger" : "trigger off"}>
      <button
        type="button"
        role="switch"
        className="switch"
        aria-checked={enabled}
        aria-label={texts.enabled(title)}
        onClick={() => void onChange(saveTrigger(draftOf(trigger), !enabled, id))}
      />
      <div className="what">
        <b>{title}</b>
        <span className="dim small">{name}</span>
        {project && (
          <a className="small" href={projectLink(project.id, "triggers")}>
            {project.name}
          </a>
        )}
      </div>
      <dl>
        <dt>{texts.trigger}</dt>
        <dd>{describeStart(trigger, allTexts, language)}</dd>
        <dt>{texts.limit}</dt>
        {describeLimits(trigger, allTexts, language).map((line) => (
          <dd key={line}>{line}</dd>
        ))}
      </dl>
      <dl>
        <dt>{texts.last}</dt>
        <dd>{lastChat ? <a href={chatLink(lastChat.id)}>{last}</a> : last}</dd>
        {trigger.when.kind === "schedule" && (
          <>
            <dt>{texts.next}</dt>
            <dd>{nextRun ? formatMoment(nextRun, language) : texts.notPlanned}</dd>
          </>
        )}
      </dl>
      <div className="acts">
        <button
          type="button"
          className={running ? "running" : undefined}
          disabled={running}
          onClick={() => void onChange(runTrigger(id))}
        >
          {running ? texts.running : texts.runNow}
        </button>
        {deleting ? (
          <span>
            <button
              type="button"
              className="plain alert"
              title={allTexts.chats.deleteWarning}
              onClick={() => void onChange(deleteTrigger(id))}
            >
              {allTexts.chats.confirmDelete}
            </button>
            <button type="button" className="plain" onClick={() => setDeleting(false)}>
              {allTexts.chats.cancel}
            </button>
          </span>
        ) : (
          <span>
            <button type="button" className="plain" onClick={onEdit}>
              {texts.edit}
            </button>
            <button type="button" className="plain" onClick={() => setDeleting(true)}>
              {allTexts.chats.delete}
            </button>
          </span>
        )}
      </div>
      {reason && <p className="notice error">{explain(allTexts, reason)}</p>}
    </div>
  );
}

type FormProps = {
  experts: Expert[];
  models: ModelOption[];
  /** What the form begins with */
  start: TriggerDraft;
  changes: Changes;
  onSave: (draft: TriggerDraft) => Promise<void>;
};

const NEW: Omit<TriggerDraft, "expert"> = {
  title: "",
  message: "",
  when: { kind: "schedule", time: "09:00", days: [] },
  maxTokens: 200_000,
  maxRunsPerDay: 3,
};

function TriggerForm({ experts, models, start, changes, onSave }: FormProps) {
  const allTexts = useTexts();
  const texts = allTexts.triggers;
  const draft = { ...start, ...changes.value };
  const { when } = draft;
  const change = (changed: Partial<TriggerDraft>) => changes.set((now) => ({ ...now, ...changed }));

  function submit(event: FormEvent) {
    event.preventDefault();
    void onSave(draft);
  }

  return (
    <form className="settings card" onSubmit={submit}>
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
            <Weekdays
              chosen={when.days}
              onChange={(days) => change({ when: { ...when, days } })}
            />
          </div>
        </>
      )}
      <EffortPicker
        offered={offeredEfforts(models, experts.find(({ id }) => id === draft.expert)?.usual.model ?? null)}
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
      {changes.isOutdated && <p className="notice">{allTexts.outdated.replaced}</p>}
      <div className="choices">
        <button type="submit" className="main">
          {texts.save}
        </button>
        <button type="button" onClick={changes.finish}>
          {allTexts.chats.cancel}
        </button>
      </div>
    </form>
  );
}

function draftOf(trigger: Trigger): TriggerDraft {
  const { expert, project, title, message, when, effort, maxTokens, maxRunsPerDay } = trigger;
  return { expert, project, title, message, when, effort, maxTokens, maxRunsPerDay };
}
