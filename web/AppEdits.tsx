import { useContext, useEffect } from "react";
import type { ModelOption } from "../shared/chat.ts";
import type { ConfigFile, SettingKey } from "../shared/config.ts";
import { toDate } from "../shared/days.ts";
import type { Effort } from "../shared/effort.ts";
import { locales, type Language, type Texts } from "../shared/locales/index.ts";
import { standingOf, type AppAction, type AppEdit } from "../shared/operations.ts";
import type { Schedule } from "../shared/triggers.ts";
import { fetchSettings, undoAppEdit } from "./api.ts";
import { Difference } from "./ChangeView.tsx";
import { compareLines } from "./difference.ts";
import { nameOfKeys } from "./keys.ts";
import { useLanguage, useTexts } from "./language.ts";
import { usePeople, type People } from "./people.ts";
import { chatLink, pageLink, projectLink } from "./place.ts";
import { SettingsChangeContext } from "./settingsChange.ts";
import { describeDays, describeStart } from "./triggerTexts.ts";
import type { Overview } from "./useOverview.ts";

type Props = {
  edits: AppEdit[];
  actions?: AppAction[];
  overview: Overview;
  /** What the settings file says. Not set until it is loaded */
  settings?: ConfigFile;
  models?: ModelOption[];
  onChange: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** What tsukibito has changed about the app, in the conversation. Most of it can be undone. */
export function AppEdits({ edits, actions, overview, settings, models, onChange, onError }: Props) {
  const { operations: texts } = useTexts();
  const onSettings = useContext(SettingsChangeContext);
  const changesSettings = edits.some(({ thing }) => thing === "setting" || thing === "expert");
  // The rest of the screen goes by the settings, too.
  useEffect(() => {
    if (changesSettings) fetchSettings().then(onSettings, onError);
  }, [changesSettings]);

  const state = settings && { ...overview, daysOff: overview.tasks?.daysOff ?? [], settings };
  const undo = async (edit: AppEdit) => {
    try {
      await undoAppEdit(edit);
      if (changesSettings) onSettings(await fetchSettings());
      await onChange();
    } catch (error) {
      onError(error);
    }
  };
  return (
    <ul className="edits">
      {edits.map((edit) => {
        const standing = state && standingOf(edit, state);
        return (
          <li key={`${edit.thing} ${edit.id} ${edit.field}`}>
            <Edit edit={edit} isDone isUndone={standing === "undone"} link={linkOf(edit, overview)} models={models} />
            {standing === "standing" && (
              <p className="small">
                <button type="button" className="plain" onClick={() => void undo(edit)}>
                  {texts.undo}
                </button>
              </p>
            )}
          </li>
        );
      })}
      <Actions actions={actions} isDone />
    </ul>
  );
}

/** What tsukibito wants to change, in its question */
export function WantedEdits({ edits, actions }: Pick<Props, "edits" | "actions">) {
  return (
    <ul className="edits">
      {edits.map((edit) => (
        <li key={`${edit.thing} ${edit.id} ${edit.field}`}>
          <Edit edit={edit} />
        </li>
      ))}
      <Actions actions={actions} />
    </ul>
  );
}

/** Without what only the app needs, to see whether something has changed meanwhile */
const shown = ({ updatedAt: _, ...given }: AppAction["given"]) => Object.entries(given);

/** What else the screens can do. It can't be undone here. */
function Actions({ actions = [], isDone = false }: Pick<Props, "actions"> & { isDone?: boolean }) {
  const texts = useTexts();
  const people = usePeople();
  const { actions: titles, given: labels, values, missing, allExperts, usual, finished, none, on, off } = texts.operations;
  const read = (value: unknown): string => {
    if (typeof value === "boolean") return value ? on : off;
    if (value === null || value === "" || (Array.isArray(value) && value.length === 0)) return none;
    if (Array.isArray(value)) return value.map(read).join(", ");
    if (typeof value === "object") return Object.values(value).map(read).join(" ");
    return values[value as keyof typeof values] ?? String(value);
  };
  const say = (name: string, value: unknown): string => {
    if (value === null) return missing[name as keyof typeof missing] ?? usual;
    if (name !== "experts") return read(value);
    const experts = value as string[];
    return experts.length === 0 ? allExperts : read(experts.map((id) => people(id).name));
  };
  return actions.map(({ action, about, given }, index) => (
    <li key={index}>
      <p>
        {isDone && <span className="small dim">{finished} </span>}
        {titles[action]}
        {about.length > 0 && <b> {about.join(", ")}</b>}
      </p>
      {shown(given).map(([name, value]) => (
        <p key={name} className="small">
          <span className="dim">{labels[name as keyof typeof labels] ?? name}</span> {say(name, value)}
        </p>
      ))}
    </li>
  ));
}

type EditProps = { edit: AppEdit; isDone?: boolean; isUndone?: boolean; link?: string; models?: ModelOption[] };

function Edit({ edit, isDone = false, isUndone = false, link, models = [] }: EditProps) {
  const texts = useTexts();
  const language = useLanguage();
  const people = usePeople();
  const { operations } = texts;
  const { before, after, usual, field } = edit;
  const act = actOf(edit);
  const isText = field === "instructions" || (edit.thing === "setting" && edit.id === "instructions");
  const read = (value: unknown) => nameValue(edit, value ?? usual, { texts, language, people, models });
  const name = nameOf(edit, texts, people, language);
  const label = isUndone ? operations.undone : act ? operations.acts[act][isDone ? 1 : 0] : operations.fields[field as keyof typeof operations.fields];
  return (
    <>
      <p>
        <span className="small dim">{label}</span> {link ? <a href={link}>{name}</a> : <b>{name}</b>}
      </p>
      {!act && !isUndone && isText && <Difference text={linesBetween(before, after)} />}
      {!act && !isUndone && !isText && (
        <p className="small facts">
          <span>
            <s>{read(before)}</s> → {read(after)}
          </span>
        </p>
      )}
    </>
  );
}

/** Rules can be long, so only the lines around what is different are shown. */
function linesBetween(before: unknown, after: unknown): string {
  const [old, now] = [before, after].map((text) => (text ? `${text}\n` : ""));
  const lines = compareLines(old!, now!) ?? now!;
  return lines.replace(/^@@.*\n/, "");
}

type Act = keyof Texts["operations"]["acts"];

/** What a change is called that a single word says. null if something has another value */
function actOf({ field, after }: AppEdit): Act | null {
  switch (field) {
    case "tidied":
      return after ? "put_away" : "brought_back";
    case "done":
      return "done";
    case "gone":
      return "deleted";
    case "enabled":
      return after ? "on" : "off";
    case "run":
      return "started";
    case "paused":
      return after ? "paused" : "resumed";
    case "off":
      return after ? "day_off" : "working_day";
    case "state":
      return after === "active" ? "resumed" : (after as "paused" | "archived");
    default:
      return null;
  }
}

function nameOf({ thing, id, name }: AppEdit, texts: Texts, people: People, language: string): string {
  switch (thing) {
    case "allWork":
      return texts.operations.allWork;
    case "expert":
      return people(id).name;
    case "dayOff":
      return toDate(id).toLocaleDateString(language, { weekday: "short", month: "short", day: "numeric" });
    case "setting":
      return texts.settings.items[id as SettingKey].title;
    default:
      return name;
  }
}

/** Where to look at it, if it is still there */
function linkOf({ thing, id }: AppEdit, { chats, projects, triggers: { triggers } }: Overview): string | undefined {
  if (thing === "request" && chats.some((chat) => chat.id === id)) return chatLink(id);
  if (thing === "project" && projects.some((project) => project.id === id)) return projectLink(id);
  if (thing === "work" && triggers.some((work) => work.id === id)) return pageLink("triggers");
  return undefined;
}

type Naming = { texts: Texts; language: string; people: People; models: ModelOption[] };

function nameValue({ thing, id, field }: AppEdit, value: unknown, { texts, language, people, models }: Naming): string {
  const { operations } = texts;
  if (field === "experts" && (value as string[]).length === 0) return operations.allExperts;
  if (value === undefined || value === null) return operations.usual;
  if (value === "" || (Array.isArray(value) && value.length === 0)) return operations.none;
  if (field === "experts") return (value as string[]).map((expert) => people(expert).name).join(", ");
  if (field === "when") return describeStart({ when: value as Schedule }, texts, language);
  if (field === "model" || id === "defaultModel") return models.find((model) => model.id === value)?.name ?? String(value);
  if (field === "effort" || id === "defaultEffort") return texts.effort.levels[value as Effort];
  if (thing === "setting") {
    if (typeof value === "boolean") return value ? operations.on : operations.off;
    if (id === "language" || id === "voice.language") return locales[value as Language].languageName;
    if (id === "workday.days") return describeDays(value as number[], texts.triggers, language);
    if (id === "brief.parts") return (value as (keyof Texts["brief"]["parts"])[]).map((part) => texts.brief.parts[part]).join(", ");
    if (id.startsWith("shortcuts.")) return nameOfKeys(String(value));
    if (typeof value === "number") return value.toLocaleString(language);
  }
  return Array.isArray(value) ? value.join(", ") : String(value);
}
