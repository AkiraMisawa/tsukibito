// The addresses of the pages. A page can also stand beside a conversation.
import type { ChatSummary } from "./chat.ts";
import { isDay } from "./days.ts";
import type { NoteRef } from "./notes.ts";
import { OUTSIDE } from "./projects.ts";

const PAGES = [
  "requests",
  "reviews",
  "standards",
  "triggers",
  "usage",
  "new-expert",
  "new-trigger",
  "new-topic",
  "archive",
] as const;
const EXPERT_TABS = ["requests", "triggers", "knowledge", "settings"] as const;
const PROJECT_VIEWS = ["new", "requests", "tasks", "files", "triggers", "settings", "knowledge"] as const;
export const TASK_VIEWS = ["list", "calendar", "finished"] as const;

export type ExpertTab = (typeof EXPERT_TABS)[number] | "talk";
/** "talk" is the conversation that was open before, or else the last one. "new" begins another. */
export type ProjectView = (typeof PROJECT_VIEWS)[number] | "talk";
export type TasksView = (typeof TASK_VIEWS)[number];

/** What the page shows. It is the part of the URL after # */
export type Place =
  | { kind: "home" }
  | { kind: (typeof PAGES)[number] }
  /** `from` is the conversation that moves into the project */
  | { kind: "new-project"; from?: string }
  /** `file` is the open one of what the expert knows */
  | { kind: "expert"; id: string; tab: ExpertTab; file?: string }
  /** `file` is the open one of what the project keeps, the open part of its settings, or see `givenLink` and `noteLink` */
  | { kind: "project"; id: string; view: ProjectView; file?: string }
  /** The results of all conversations, or `file`, one that belongs to no project */
  | { kind: "results"; file?: string }
  /** `task` is the id of the open one */
  | { kind: "tasks"; view: TasksView; task?: string }
  /** `day` is one of the week. This week without it */
  | { kind: "week"; day?: string }
  /** The meetings and the plan of a day. Today without it */
  | { kind: "day"; day?: string }
  /** The page or the file, with the place in it to go to */
  | { kind: "settings"; json: boolean; setting?: string }
  | { kind: "chat"; id: string };

const EXPERT = "expert";
const PROJECT = "project";
const NEW_PROJECT = "new-project";
const RESULTS = "results";
const TASKS = "tasks";
const WEEK = "week";
const DAY = "day";
const SETTINGS = "settings";
const JSON_VIEW = "json";
/** Parts of the settings page. Those with the secrets aren't in the file. */
export const PERMISSIONS = "permissions";
export const SECRETS = "secrets";
export const VOICE = "voice";
export const DIAGRAMS = "diagrams";

export const homeLink = "#";
export const pageLink = (page: (typeof PAGES)[number]) => `#${page}`;
export const settingsLink = `#${SETTINGS}`;
export const permissionsLink = `#${SETTINGS}/${PERMISSIONS}`;
export const secretsLink = `#${SETTINGS}/${SECRETS}`;
export const briefSettingsLink = `#${SETTINGS}/brief.notify`;
export const voiceLink = `#${SETTINGS}/${VOICE}`;
export const diagramSettingsLink = `#${SETTINGS}/${DIAGRAMS}`;
export const settingsFileLink = (setting?: string) =>
  `#${[SETTINGS, JSON_VIEW, ...(setting ? [setting] : [])].join("/")}`;
export const newProjectLink = (from?: string) => `#${[NEW_PROJECT, ...(from ? [from] : [])].join("/")}`;
export function tasksLink(view: TasksView = "list", task?: string): string {
  const parts = task ? [view, task] : view === "list" ? [] : [view];
  return `#${[TASKS, ...parts].join("/")}`;
}
export const weekLink = (day?: string) => `#${[WEEK, ...(day ? [day] : [])].join("/")}`;
export const dayLink = (day?: string) => `#${[DAY, ...(day ? [day] : [])].join("/")}`;
export const chatLink = (id: string) => `#${id}`;

/** What belongs to no project has only its name in the address. */
const RESULT = "files/";
export const resultsLink = `#${RESULTS}`;
export const resultLink = (file: string) => `${resultsLink}/${encodeURIComponent(file.slice(RESULT.length))}`;

/** Without a tab, a new request to the expert */
export function expertLink(id: string, tab: ExpertTab = "talk", file?: string): string {
  return linkTo(EXPERT, id, tab, file);
}

/** Also for what belongs to no project, with `OUTSIDE` as the id */
export function projectLink(id: string, view: ProjectView = "talk", file?: string): string {
  if (id === OUTSIDE) return file ? resultLink(file) : resultsLink;
  return linkTo(PROJECT, id, view, file);
}

/** What a project uses where the user has it. The rest of its files have other names in the address */
const GIVEN = "given/";

/** Opens a folder or a file that a project uses where it is. `path` is as the project names it, or complete. */
export const givenLink = (id: string, path: string) => projectLink(id, "files", GIVEN + path);

/** Reads what `givenLink` puts into the address. null for the files that the project keeps itself */
export const readGivenPlace = (file: string) => (file.startsWith(GIVEN) ? file.slice(GIVEN.length) : null);

/** Opens what an expert knows, beside the conversation if it belongs to a project. */
export function noteLink({ expert, file }: Omit<NoteRef, "title">, thread: ChatSummary | undefined): string {
  if (!thread?.project) return expertLink(expert, "knowledge", file);
  return projectLink(thread.project, "knowledge", [thread.id, expert, file].join("/"));
}

/** Reads what `noteLink` puts into the address of a project. */
export function readNotePlace(place: string): Omit<NoteRef, "title"> & { thread: string } {
  const [thread = "", expert = "", ...file] = place.split("/");
  return { thread, expert, file: file.join("/") };
}

/** Whether a link that a model has written leads to a page of the app */
export function isPageLink(link: string): boolean {
  if (!link.startsWith("#")) return false;
  const [kind = "", id] = link.slice(1).split("/");
  if (kind === EXPERT || kind === PROJECT) return !!id;
  return [...PAGES, SETTINGS, TASKS, WEEK, DAY, NEW_PROJECT, RESULTS].some((page) => page === kind);
}

/** Whether a page can stand beside a conversation. Those to begin something new are conversations themselves */
export function isShowable(place: Place): boolean {
  return place.kind === "expert" ? place.tab !== "talk" : place.kind !== "home" && !place.kind.startsWith("new-");
}

function linkTo(kind: string, id: string, view: string, file?: string): string {
  const parts = [id, ...(view === "talk" ? [] : [view]), ...(file ? [file] : [])];
  return `#${[kind, ...parts.map(encodeURIComponent)].join("/")}`;
}

/** Reads an address of the app, which begins with # if it isn't empty */
export function readPlace(address: string): Place {
  const hash = address.slice(1);
  if (!hash) return { kind: "home" };
  const page = PAGES.find((page) => page === hash);
  if (page) return { kind: page };
  const [kind, ...parts] = hash.split("/");
  if (kind === SETTINGS) {
    const json = parts[0] === JSON_VIEW;
    return { kind, json, setting: parts[json ? 1 : 0] };
  }
  if (kind === NEW_PROJECT) return { kind, from: parts[0] };
  if (kind === RESULTS) {
    // Models know it by its whole path.
    const name = parts.map(decodeURIComponent).join("/").replace(RESULT, "");
    return { kind, file: name ? RESULT + name : undefined };
  }
  if (kind === TASKS) {
    return { kind, view: TASK_VIEWS.find((each) => each === parts[0]) ?? "list", task: parts[1] };
  }
  if (kind === WEEK || kind === DAY) return { kind, day: parts.find(isDay) };
  if (kind !== EXPERT && kind !== PROJECT) return { kind: "chat", id: hash };
  const [id = "", view, file] = parts.map(decodeURIComponent);
  if (kind === PROJECT) {
    return { kind, id, view: PROJECT_VIEWS.find((each) => each === view) ?? "talk", file };
  }
  return { kind, id, tab: EXPERT_TABS.find((each) => each === view) ?? "talk", file };
}
