import { isAbsolute } from "node:path";
import { z } from "zod";
import type { ModelOption } from "../shared/chat.ts";
import { configSchema, type ConfigFile, type SettingKey } from "../shared/config.ts";
import { TIME_PATTERN } from "../shared/days.ts";
import { efforts } from "../shared/effort.ts";
import { en } from "../shared/locales/en.ts";
import {
  editable,
  isSame,
  readNow,
  readSetting,
  standingOf,
  type AppAction,
  type AppEdit,
  type AppState,
  type Field,
  type Thing,
} from "../shared/operations.ts";
import { oneLine } from "../shared/plainText.ts";
import type { ProjectState } from "../shared/projects.ts";
import { shortId } from "../shared/requestId.ts";
import { listSettings } from "../shared/settings.ts";
import type { Schedule, Trigger, Triggers } from "../shared/triggers.ts";
import { normalize } from "../shared/words.ts";
import type { Agent } from "./agent.ts";
import { type AppActions, isReading, type Wanted } from "./appActions.ts";
import { jsonSchema } from "./configFile.ts";
import { UserError } from "./errors.ts";
import { find, hasWords } from "./finding.ts";
import { findModel } from "./modelNames.ts";
import { projectChangeSchema } from "./projects.ts";
import { placeOf } from "./repositoryAddress.ts";
import { dayOffSchema, type Tasks } from "./tasks.ts";

const MAX_TITLE = 200;
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/**
 * The settings that tsukibito can change: "undo" at once, "ask" once the user agrees. It can't change
 * any other, so a new setting is out of its reach until somebody decides about it here.
 */
export const SETTINGS: Partial<Record<SettingKey, "undo" | "ask">> = {
  language: "undo",
  "appearance.fontSize": "undo",
  "appearance.fontFamily": "undo",
  "appearance.codeFontFamily": "undo",
  "appearance.replyUsage": "undo",
  "shortcuts.list": "undo",
  "shortcuts.pane": "undo",
  "shortcuts.changes": "undo",
  "voice.language": "undo",
  "voice.microphone": "undo",
  "workday.start": "undo",
  "workday.end": "undo",
  "workday.breakStart": "undo",
  "workday.breakEnd": "undo",
  "workday.days": "undo",
  "workday.buffer": "undo",
  "brief.notify": "undo",
  "brief.time": "undo",
  "brief.parts": "undo",
  startAtLogin: "undo",
  keepAwake: "undo",
  "diagramsForWork.notes": "undo",
  "diagramsForWork.tech": "undo",
  "diagramsForWork.charts": "undo",
  "diagramsForWork.colours": "undo",
  "diagramsForWork.direction": "undo",
  "diagramsForWork.size": "undo",
  "diagramsToShow.notes": "undo",
  "diagramsToShow.tech": "undo",
  "diagramsToShow.charts": "undo",
  "diagramsToShow.colours": "undo",
  "diagramsToShow.direction": "undo",
  "diagramsToShow.size": "undo",
  instructions: "ask",
  diagramWishes: "ask",
  defaultModel: "ask",
  defaultEffort: "ask",
  parallelRequests: "ask",
  reviewTokensPerDay: "ask",
  commentTokensPerDay: "ask",
  taskTokensPerDay: "ask",
};

type Operation = {
  thing: Thing;
  field: Field | ((given: string, desk: Context) => Field);
  /** What it is afterwards. Throws what is wrong with `given` */
  to: (given: string, now: unknown, context: Context) => unknown;
  /** Whether the user agrees first. Everything else they can undo */
  asks?: boolean | ((field: Field) => boolean);
};

type Context = {
  experts: { id: string; name: string }[];
  models: ModelOption[];
  /** The model of the conversation */
  near: string;
};

const always = (value: unknown) => () => value;

const OPERATIONS = {
  rename_request: { thing: "request", field: "title", to: readTitle },
  put_away_request: { thing: "request", field: "tidied", to: always(true) },
  bring_back_request: { thing: "request", field: "tidied", to: always(false) },
  end_request: { thing: "request", field: "done", to: always(true) },
  delete_request: { thing: "request", field: "gone", to: always(true), asks: true },
  switch_on_trigger: { thing: "work", field: "enabled", to: always(true) },
  switch_off_trigger: { thing: "work", field: "enabled", to: always(false) },
  set_time_of_trigger: { thing: "work", field: "when", to: readSchedule },
  run_trigger: { thing: "work", field: "run", to: always(true) },
  delete_trigger: { thing: "work", field: "gone", to: always(true), asks: true },
  pause_all_triggers: { thing: "allWork", field: "paused", to: always(true) },
  resume_all_triggers: { thing: "allWork", field: "paused", to: always(false) },
  rename_project: { thing: "project", field: "name", to: readTitle },
  set_goal: { thing: "project", field: "goal", to: (given) => given },
  set_rules: { thing: "project", field: "instructions", to: (given) => given, asks: true },
  add_rule: { thing: "project", field: "instructions", to: (given, now) => [now, needed(given)].filter(Boolean).join("\n"), asks: true },
  add_to_project: { thing: "project", field: partOf, to: addTo, asks: (field) => field !== "experts" },
  take_from_project: { thing: "project", field: partOf, to: takeFrom },
  pause_project: { thing: "project", field: "state", to: always("paused") },
  resume_project: { thing: "project", field: "state", to: always("active") },
  archive_project: { thing: "project", field: "state", to: always("archived") },
  delete_project: { thing: "project", field: "gone", to: always(true), asks: true },
  set_expert_model: { thing: "expert", field: "model", to: readModel, asks: true },
  set_expert_effort: { thing: "expert", field: "effort", to: readEffort, asks: true },
  add_day_off: { thing: "dayOff", field: "off", to: always(true) },
  remove_day_off: { thing: "dayOff", field: "off", to: always(false) },
  change_setting: { thing: "setting", field: "value", to: always(undefined) },
} satisfies Record<string, Operation>;

const LISTS = ["list_triggers", "list_projects", "list_settings", "list_more"] as const;
type List = (typeof LISTS)[number];
/** "more" does anything else that the screens can do. */
const names = [...LISTS, ...(Object.keys(OPERATIONS) as (keyof typeof OPERATIONS)[]), "more"] as const;

/** What tsukibito wants to do. Sent with every message, so the names have to say it. */
export const stepSchema = z.strictObject({
  do: z.enum(names),
  to: z.string().optional().describe("Id or words from the name or setting, or YYYY-MM-DD"),
  value: z.string().optional().describe("Such as 08:30 mon,fri. Empty for the usual one"),
});
export type Step = z.infer<typeof stepSchema>;

type Sources = {
  agent: Pick<
    Agent,
    | ("chats" | "models" | "experts" | "projects" | "triggers" | "pauseAutomaticWork")
    | ("renameRequest" | "tidyRequest" | "finishRequest" | "delete" | "setProjectState" | "deleteProject")
  >;
  tasks: Tasks;
  settings: SettingsAccess;
  actions: () => AppActions;
};

/** What tsukibito changes for the user, or wants to */
export type AppChanges = { edits: AppEdit[]; actions: AppAction[] };

export type SettingsAccess = {
  /** What the file says */
  read: () => ConfigFile;
  change: (path: string[], value: unknown) => Promise<void>;
};

/** Lets tsukibito change for the user what they could change themselves in the app. Each change can be undone, or is confirmed. */
export class AppDesk {
  readonly #from: Sources;

  constructor(sources: Sources) {
    this.#from = sources;
  }

  /**
   * Does all of the steps, or none. `project` is the one of the conversation, which reaches no others.
   * With `offers`, the user hasn't asked for it, and confirms whatever it is.
   */
  async take(
    steps: Step[],
    { project, model, offers = false }: { project: string | undefined; model: string; offers?: boolean },
    confirm: (changes: AppChanges) => Promise<boolean>,
  ): Promise<{ text: string } & AppChanges> {
    const seen: string[] = [];
    const wanted: Wanted[] = [];
    const changes: { name: keyof typeof OPERATIONS; to?: string; value?: string }[] = [];
    for (const { do: name, to = "", value = "" } of steps) {
      if (isList(name)) seen.push(await this.#list(name, to, project));
      else if (name !== "more") changes.push({ name, to, value });
      else {
        const more = await this.#from.actions().read(to, value, { project, model });
        if (more.action) wanted.push(more);
        else seen.push(await more.run());
      }
    }
    const { edits, asks } = await this.#plan(changes, { project, model });
    const actions = wanted.map(({ action, about, given }) => ({ action: action!, about, given }));
    if (edits.length + actions.length === 0) {
      return { text: [...seen, ...(changes.length > 0 ? ["It is like that already"] : [])].join("\n\n"), edits, actions };
    }

    if (asks || offers || actions.length > 0) {
      if (!(await confirm({ edits, actions }))) throw new Error("The user declined, so nothing was changed. Ask what they want instead");
      const now = await this.#state();
      if (edits.some((edit) => !isSame(readNow(edit, now), edit.before))) {
        throw new Error("Nothing was changed, because something else has changed it meanwhile. Look again");
      }
    }
    for (const edit of edits) await this.#write(edit, edit.after);
    if (edits.length > 0) {
      seen.push(["Done. The user sees each change, with a button to undo it if that is possible", ...edits.map(describe)].join("\n"));
    }
    for (const [index, { action, run }] of wanted.entries()) {
      try {
        seen.push(`Done: ${en.operations.actions[action!]}. ${await run()}`.trim());
      } catch (error) {
        const reason = `This one failed, and nothing after it was done: ${en.operations.actions[action!]}. ${(error as Error).message}`;
        // What was done before stays, and the user has to see it.
        if (edits.length + index === 0) throw new Error(reason);
        return { text: [...seen, reason].join("\n\n"), edits, actions: actions.slice(0, index) };
      }
    }
    return { text: seen.join("\n\n"), edits, actions };
  }

  /** Works out what is different afterwards, and whether the user has to agree first. */
  async #plan(
    changes: { name: keyof typeof OPERATIONS; to?: string; value?: string }[],
    { project, model }: { project: string | undefined; model: string },
  ): Promise<{ edits: AppEdit[]; asks: boolean }> {
    if (changes.length === 0) return { edits: [], asks: false };
    const context = { experts: this.#experts(project), models: (await this.#from.agent.models()).options, near: model };
    const state = await this.#state();
    const edits: AppEdit[] = [];
    let asks = false;
    for (const { name, ...step } of changes) {
      const { edit, isConfirmed } = plan(OPERATIONS[name], step, { state, project, context, edits });
      asks ||= isConfirmed;
      // What several steps change about the same thing is one change for the user.
      const earlier = edits.find((other) => isAboutSame(edit, other));
      if (earlier) earlier.after = edit.after;
      else edits.push(edit);
    }
    const real = edits.filter(({ before, after }) => !isSame(before, after));
    return { edits: real, asks: asks && real.length > 0 };
  }

  /** Throws which there are if it isn't clear. */
  findWork(given: string, project: string | undefined): Trigger {
    return find(worksOf(this.#from.agent.triggers.list(), project).map(titled), given, "automatic work");
  }

  /** Takes a change back, unless the same thing has changed again since. */
  async undo(edit: AppEdit): Promise<void> {
    if (standingOf(edit, await this.#state()) !== "standing") throw new UserError("changed-since", undefined, 409);
    await this.#write(edit, edit.before);
  }

  async #state(): Promise<AppState> {
    const { agent, tasks, settings } = this.#from;
    return {
      chats: await agent.chats(),
      triggers: agent.triggers.list(),
      projects: agent.projects.list(),
      daysOff: tasks.list().daysOff,
      settings: settings.read(),
    };
  }

  #experts(project: string | undefined): Context["experts"] {
    const all = this.#from.agent.experts.list();
    return all.filter(({ id }) => project === undefined || this.#from.agent.projects.includes(project, id));
  }

  async #write({ thing, id, field }: AppEdit, value: unknown): Promise<void> {
    const { agent, tasks, settings } = this.#from;
    switch (thing) {
      case "request":
        if (field === "title") return agent.renameRequest(id, value as string);
        if (field === "tidied") return agent.tidyRequest(id, value as boolean);
        return field === "done" ? agent.finishRequest(id) : agent.delete(id);
      case "work":
        if (field === "run") return agent.triggers.runNow(id);
        return field === "gone" ? agent.triggers.delete(id) : agent.triggers.change(id, { [field]: value });
      case "allWork":
        return agent.pauseAutomaticWork(value as boolean);
      case "project":
        if (field === "state") return agent.setProjectState(id, value as ProjectState);
        return field === "gone" ? agent.deleteProject(id) : agent.projects.change(id, { [field]: value });
      case "expert":
        return settings.change(["experts", id, field], value);
      case "dayOff":
        return tasks.setDayOff({ day: id, off: value as boolean });
      case "setting":
        return settings.change(id.split("."), value);
    }
  }

  async #list(name: List, to: string, project: string | undefined): Promise<string> {
    if (name === "list_more") return this.#from.actions().describe(to);
    const state = await this.#state();
    if (name === "list_settings") return describeSettings(state.settings);
    if (name === "list_triggers" && to) {
      const { expert, title, message, when, effort, maxTokens, maxRunsPerDay } = this.findWork(to, project);
      return JSON.stringify({ expert, title, message, when, effort, maxTokens, maxRunsPerDay });
    }
    if (name === "list_triggers") {
      const lines = worksOf(state.triggers, project).map(describeWork);
      const paused = state.triggers.paused ? ["All of it is paused"] : [];
      return ["Automatic work: id | title | expert | when | state", ...lines, ...paused].join("\n");
    }
    const all = state.projects.filter(({ id }) => project === undefined || id === project);
    const projects = to ? [find(all, to, "project")] : all;
    return projects
      .map(({ id, name, state, goal, instructions, experts, repositories, folders }) =>
        // The rules can be long, and are nobody's business who works elsewhere.
        JSON.stringify({ id, name, state, goal, ...(to && { rules: instructions }), experts, repositories, folders }),
      )
      .join("\n") || "There are none";
  }
}

/** Whether a step shows what only the user and tsukibito see, such as tasks, or the rules of a project. Everybody can know what can be changed. */
export const isPrivate = ({ do: name, to = "" }: Step) =>
  name === "more" ? isReading(to) : isList(name) && name !== "list_more" && !(name === "list_projects" && !to);
const isList = (name: Step["do"]): name is List => (LISTS as readonly string[]).includes(name);

const isAboutSame = (one: AppEdit, other: AppEdit) =>
  one.thing === other.thing && one.id === other.id && one.field === other.field;

type Place = {
  state: AppState;
  project: string | undefined;
  context: Context;
  /** What the steps before change */
  edits: AppEdit[];
};

/** Works out what a step changes. Throws why it can't. */
function plan(
  operation: Operation,
  { to: given = "", value = "" }: Pick<Step, "to" | "value">,
  { state, project, context, edits }: Place,
): { edit: AppEdit; isConfirmed: boolean } {
  const { thing, asks = false } = operation;
  const field = typeof operation.field === "string" ? operation.field : operation.field(value, context);
  const valueOf = (id: string) => {
    const earlier = edits.find((edit) => isAboutSame(edit, { thing, id, field, name: "" }));
    return earlier ? earlier.after : readNow({ thing, id, field }, state);
  };
  const { id, name } = locate(thing, given || (thing === "dayOff" ? value : ""), { state, project, context }, (id) => {
    const now = valueOf(id);
    // Of two with the same words, only the one that isn't like that yet can be meant.
    return typeof now === "boolean" && now === operation.to(value, now, context);
  });
  const before = valueOf(id);
  const after = thing === "setting" ? readValue(id as SettingKey, value, context) : operation.to(value, before, context);
  check({ thing, id, name, field, before, after }, { state, project });
  const isConfirmed = thing === "setting" ? SETTINGS[id as SettingKey] === "ask" : typeof asks === "function" ? asks(field) : asks;
  const usual = thing === "setting" ? readSetting(USUAL, id) : undefined;
  return { edit: { thing, id, name, field, before, after, usual }, isConfirmed };
}

/** Finds what the model names. Throws which ones there are if it isn't clear. */
function locate(
  thing: Thing,
  given: string,
  { state, project, context }: Omit<Place, "edits">,
  isSo: (id: string) => boolean,
): { id: string; name: string } {
  switch (thing) {
    case "request": {
      const requests = state.chats.filter(({ request, ...chat }) => {
        return request && !request.helps && !request.review && (project === undefined || chat.project === project);
      });
      const { id, title } = find(requests.map(titled), given, "request", isSo);
      return { id, name: title };
    }
    case "work": {
      const { id, title } = find(worksOf(state.triggers, project).map(titled), given, "automatic work", isSo);
      return { id, name: title };
    }
    case "allWork":
      return { id: "", name: "" };
    case "project": {
      const own = state.projects.filter(({ id }) => id === project);
      return find(own.length > 0 ? own : state.projects, given || own[0]?.id || "", "project");
    }
    case "expert":
      return find(context.experts, given, "expert");
    case "dayOff": {
      const day = dayOffSchema.shape.day.safeParse(given);
      if (!day.success) throw new Error(`Nothing was changed. "${given}" is no day. Write it as YYYY-MM-DD`);
      return { id: day.data, name: day.data };
    }
    case "setting": {
      if (SETTINGS[given as SettingKey]) return { id: given, name: given };
      if (given in en.settings.items) throw new Error(`Nothing was changed. Only the user can change ${given}, at #settings/${given}`);
      const fitting = settings.map(({ key }) => ({ id: key, name: titleOf(key) })).filter(({ name }) => hasWords(name, given));
      // With all of them, the next attempt fits.
      if (fitting.length === 0) throw new Error(`Nothing was changed. No setting has the words "${given}"\n${describeSettings(state.settings)}`);
      const { id } = find(fitting, given, "setting");
      return { id, name: id };
    }
  }
}

const titled = <T extends { id: string; title: string }>(thing: T) => ({ ...thing, name: thing.title });

/** What only shows in the state of the thing. Throws why it can't be changed now. */
function check({ thing, id, field, after }: AppEdit, { state, project }: Pick<Place, "state" | "project">): void {
  if (thing === "request" && (field === "tidied" ? after : field === "done")) {
    const { since, state: standing, waitsForParts } = state.chats.find((chat) => chat.id === id)!.request!;
    if (since || standing === "queued" || waitsForParts) {
      throw new Error("Nothing was changed. The request is still in progress. Stop it first with stop_request if the user wants that");
    }
  }
  if (thing === "work" && field === "run" && state.triggers.triggers.find((work) => work.id === id)?.running) {
    throw new Error("Nothing was changed. It is running already");
  }
  if (thing !== "project") return;
  // The reply that does it would break off.
  if (id === project && (field === "state" || field === "gone")) {
    throw new Error(`Nothing was changed. That isn't possible from within the project. The user can do it at #project/${project}/settings, or ask you outside of it`);
  }
  if (field === "state" || field === "gone") return;
  const read = projectChangeSchema.safeParse({ [field]: after });
  if (!read.success) throw new Error(`Nothing was changed. ${z.prettifyError(read.error)}`);
}

function needed(given: string): string {
  if (!given.trim()) throw new Error("Nothing was changed. Say in `value` what it should be");
  return given.trim();
}

function readTitle(given: string): string {
  const title = oneLine(needed(given));
  if (title.length > MAX_TITLE) throw new Error(`Nothing was changed. A name has at most ${MAX_TITLE} characters`);
  return title;
}

/** Such as "08:30", "mon,fri" or both. What isn't named stays. */
function readSchedule(given: string, now: unknown): Schedule {
  const when = now as Trigger["when"];
  if (when.kind === "files") throw new Error("Nothing was changed. This work waits for files. Use save_trigger to change that");
  const [, hours = "", minutes = ""] = /(?<!\d)(\d{1,2}):(\d{2})(?!\d)/.exec(given) ?? [];
  const time = hours ? `${hours.padStart(2, "0")}:${minutes}` : when.time;
  const words = normalize(given).match(/[a-z]+/g) ?? [];
  const named = words.flatMap((word) => {
    const day = WEEKDAYS.indexOf(word.slice(0, 3));
    return day >= 0 ? [day] : [];
  });
  const days = /weekdays|working days/i.test(given) ? [1, 2, 3, 4, 5] : /every ?day|daily/i.test(given) ? [] : named.length > 0 ? named.sort() : when.days;
  if (!TIME_PATTERN.test(time) || (!hours && isSame(days, when.days))) {
    throw new Error('Nothing was changed. Write the time as "HH:mm", with the days if they change: "08:30 mon,fri", "08:30 every day"');
  }
  return { ...when, time, days };
}

function readModel(given: string, _: unknown, { models, near }: Context): string | undefined {
  return given ? findModel(models, given, near).id : undefined;
}

function readEffort(given: string): string | undefined {
  const effort = efforts.find((level) => level === normalize(given.trim()));
  if (given && !effort) throw new Error(`Nothing was changed. The levels are ${efforts.join(", ")}`);
  return effort;
}

/** Whether a part of a project is an expert, a folder or a repository */
function partOf(given: string, { experts }: Context): "experts" | "folders" | "repositories" {
  const isExpert = experts.some(({ id, name }) => [id, normalize(name)].includes(normalize(needed(given))));
  if (isExpert) return "experts";
  return isAbsolute(given) || /^(~|[A-Za-z]:[\\/])/.test(given) ? "folders" : "repositories";
}

function addTo(given: string, now: unknown, context: Context): string[] {
  const parts = now as string[];
  const field = partOf(given, context);
  // None stands for all of them.
  if (field === "experts" && parts.length === 0) throw new Error("Nothing was changed. All experts are in this project already");
  const part = field === "experts" ? expertNamed(given, context) : given.trim();
  return parts.some((other) => isSamePart(other, part)) ? parts : [...parts, part];
}

function takeFrom(given: string, now: unknown, context: Context): string[] {
  const field = partOf(given, context);
  const listed = now as string[];
  const parts = field === "experts" && listed.length === 0 ? context.experts.map(({ id }) => id) : listed;
  const part = field === "experts" ? expertNamed(given, context) : given.trim();
  const left = parts.filter((other) => !isSamePart(other, part));
  if (left.length === parts.length) {
    throw new Error(`Nothing was changed. "${given}" isn't in the project. There are: ${parts.join(", ") || "none"}`);
  }
  if (field === "experts" && left.length === 0) throw new Error("Nothing was changed. This is the only expert of the project");
  return left;
}

const expertNamed = (given: string, { experts }: Context) =>
  experts.find(({ id, name }) => [id, normalize(name)].includes(normalize(given.trim())))!.id;

/** The user calls a repository by its name, or by any of its addresses. */
const isSamePart = (one: string, other: string) =>
  one === other || placeOf(one) === placeOf(other) || normalize(one).split(/[\\/]/).at(-1)?.replace(/\.git$/, "") === normalize(other);

/** What counts for each setting that the file doesn't have */
const USUAL = configSchema.parse({});
const settings = listSettings(jsonSchema()).filter(({ key }) => SETTINGS[key]);

function readValue(key: SettingKey, given: string, context: Context): unknown {
  if (!given) return undefined;
  if (key === "defaultModel") return readModel(given, undefined, context);
  const { type } = settings.find((setting) => setting.key === key)!.schema;
  const value = type === "string" || type === undefined ? given : readJson(given, type);
  // Only the parts that go together are checked, because others can be wrong for reasons of their own.
  const [first = "", second] = key.split(".");
  const read = configSchema.safeParse({ [first]: second ? { [second]: value } : value });
  if (!read.success) throw new Error(`Nothing was changed. ${z.prettifyError(read.error)}`);
  return value;
}

function readJson(given: string, type: string): unknown {
  try {
    return JSON.parse(given);
  } catch {
    if (type === "array") return given.split(",").map((part) => part.trim());
    throw new Error(`Nothing was changed. "${given}" should be of the type ${type}`);
  }
}

function describeSettings(values: ConfigFile): string {
  const whole = configSchema.parse(values);
  const lines = settings.map(({ key }) => {
    const value = readSetting(whole, key);
    return `${titleOf(key)} | ${value === undefined ? "the usual" : JSON.stringify(value)}`;
  });
  return ["Settings that you can change: key | meaning | now", ...lines].join("\n");
}

const titleOf = (key: SettingKey) => `${key} | ${en.settings.items[key].title}`;

const worksOf = ({ triggers }: Triggers, project: string | undefined) =>
  triggers.filter((work) => project === undefined || work.project === project);

function describeWork({ id, title, expert, when, enabled, running }: Trigger): string {
  const start = when.kind === "files" ? `new files ${when.path}` : `${when.time} ${when.days.map((day) => WEEKDAYS[day]).join(",") || "every day"}`;
  return [shortId(id), oneLine(title), expert, start, running ? "running" : enabled ? "on" : "off"].join(" | ");
}

function describe({ thing, name, field, after }: AppEdit): string {
  return `${thing} ${JSON.stringify(name)}: ${field} is now ${JSON.stringify(after) ?? "the usual one"}`;
}

/** For what the UI sends to take a change back */
export const appEditSchema = z
  .strictObject({
    thing: z.enum(Object.keys(editable) as [Thing, ...Thing[]]),
    id: z.string(),
    name: z.string(),
    field: z.string(),
    before: z.json().optional(),
    after: z.json().optional(),
    usual: z.json().optional(),
  })
  .refine(({ thing, field }) => (editable[thing] as readonly string[]).includes(field)) as z.ZodType<AppEdit>;
