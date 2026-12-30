import type { ChatSummary } from "./chat.ts";
import type { ConfigFile, SettingKey } from "./config.ts";
import type { Texts } from "./locales/index.ts";
import type { Project } from "./projects.ts";
import type { Triggers } from "./triggers.ts";

// What tsukibito changes about the app for the user, shared by the server and the UI.

/** What can change about each thing. "gone" stands for deleting it, and "run" for starting it at once. */
export const editable = {
  request: ["title", "tidied", "done", "gone"],
  work: ["enabled", "when", "run", "gone"],
  /** All automatic work together */
  allWork: ["paused"],
  project: ["name", "goal", "instructions", "experts", "repositories", "folders", "state", "gone"],
  /** What the user has chosen for an expert */
  expert: ["model", "effort"],
  dayOff: ["off"],
  setting: ["value"],
} as const;
export type Thing = keyof typeof editable;
export type Field = (typeof editable)[Thing][number];

/** Something about the app that is different now. Writing `before` again takes it back. */
export type AppEdit = {
  thing: Thing;
  /** Of the request, the work, the project or the expert. The day, or the key of the setting */
  id: string;
  /** What it was called before */
  name: string;
  field: Field;
  /** Not set where nothing was chosen, so that the usual one counted */
  before?: unknown;
  after?: unknown;
  /** What counts for a setting while nothing is chosen, if there is such a thing */
  usual?: unknown;
};

/** Something else that the screens can do */
export type AppAction = {
  action: ActionName;
  /** The names of what it is about */
  about: string[];
  /** What was said about it */
  given: Record<string, unknown>;
};
export type ActionName = keyof Texts["operations"]["actions"];

/** What the app has to know to tell how things are */
export type AppState = {
  chats: ChatSummary[];
  triggers: Triggers;
  projects: Project[];
  daysOff: string[];
  /** What the settings file says */
  settings: ConfigFile;
};

const FINAL = new Set<Field>(["done", "run", "gone"]);

/** How something is now. undefined if it isn't there, or if nothing is chosen */
export function readNow({ thing, id, field }: Pick<AppEdit, "thing" | "id" | "field">, app: AppState): unknown {
  switch (thing) {
    case "request": {
      const chat = app.chats.find((chat) => chat.id === id);
      if (field === "title") return chat?.title;
      if (field === "tidied") return chat && !!chat.request?.tidied;
      return field === "done" ? chat?.request?.state === "done" : !chat;
    }
    case "work": {
      const work = app.triggers.triggers.find((trigger) => trigger.id === id);
      if (field === "run") return work?.running;
      return field === "gone" ? !work : work?.[field as "enabled" | "when"];
    }
    case "allWork":
      return app.triggers.paused;
    case "project": {
      const project = app.projects.find((project) => project.id === id);
      return field === "gone" ? !project : project?.[field as "name"];
    }
    case "expert":
      return app.settings.experts?.[id]?.[field as "model" | "effort"];
    case "dayOff":
      return app.daysOff.includes(id);
    case "setting":
      return readSetting(app.settings, id);
  }
}

/** What the file says about a setting */
export function readSetting(settings: ConfigFile, key: SettingKey | string): unknown {
  return key.split(".").reduce<unknown>((value, name) => (value as Record<string, unknown> | undefined)?.[name], settings);
}

/** "standing" if it can be undone, and "over" if it can't, or if the same thing has changed again since */
export function standingOf(edit: AppEdit, app: AppState): "standing" | "undone" | "over" {
  if (FINAL.has(edit.field)) return "over";
  const now = readNow(edit, app);
  if (isSame(now, edit.after)) return "standing";
  return isSame(now, edit.before) ? "undone" : "over";
}

/** Whether two values say the same */
export const isSame = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);
