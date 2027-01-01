import type { ChosenLook } from "./diagram.ts";
import type { Effort } from "./effort.ts";
import type { Problem } from "./problems.ts";

/** What the user says about a project. All of it is in its PROJECT.md */
export type ProjectDraft = {
  name: string;
  /** What is true once the project is done */
  goal: string;
  /** What everybody who works on it has to keep to */
  instructions: string;
  /** Ids of the experts that tsukibito may ask in it. All of them if empty */
  experts: string[];
  /** Addresses of the repositories whose code the experts may change in it */
  repositories: string[];
  /** Folders and files on this computer that the experts may read in it */
  folders: string[];
  /** For requests and automatic work of experts that have none of their own. null stands for the usual one */
  model: string | null;
  effort: Effort | null;
  /** For new conversations with tsukibito. null stands for the usual one */
  managerModel: string | null;
  managerEffort: Effort | null;
  /** Whether the user hears of it while they look at something else. Without this, of nothing below */
  notify: boolean;
  /** Of questions of tsukibito, and of what it has done by itself */
  notifyManager: boolean;
  notifyRequests: NotifyRequests;
  /** Whether a reply that a usage limit has broken off goes on by itself */
  resumeAfterLimit: boolean;
};

/** "needed" stands for those that need the user */
export const notifyRequests = ["all", "needed", "none"] as const;
export type NotifyRequests = (typeof notifyRequests)[number];

/**
 * In a paused project nothing goes on or begins. An archived one is paused, too, and out of the way.
 */
export const projectStates = ["active", "paused", "archived"] as const;
export type ProjectState = (typeof projectStates)[number];

export type Project = ProjectDraft & {
  /** The name of the folder */
  id: string;
  /** Where the folder is */
  directory: string;
  state: ProjectState;
  /** Why it can't be used */
  problem: Problem | null;
};

/** Something that is kept in the folder of a project */
export type ProjectFile = {
  /** Relative to the folder of the project, with / on every system */
  file: string;
  /** What everybody who works on the project has to know, or a result */
  kind: "memory" | "files";
  /** The first heading of something in the memory, or else the name of the file */
  title: string;
  /** Set if the user wants everybody to know of it, also when it is old */
  pinned?: true;
  /** How the user wants to see a diagram */
  look?: ChosenLook;
} & FileVersion;

/** How many of the newest every conversation of a project knows by name from the beginning */
export const LISTED: Record<ProjectFile["kind"], number> = { memory: 40, files: 10 };

/** A file of the user that something in a project was taken from */
export type Origin = {
  /** The sheet that was filled from it. Not set if all of it is a copy */
  sheet?: string;
  path: string;
  /** When the file had been changed before it was read, in ISO 8601 */
  modifiedAt: string;
};

/** `now` is when it was changed last: null if it isn't there, and not set if nobody can tell. */
export type OriginState = Origin & { now?: string | null };

/** A folder or a file of the user that a project uses where it is */
export type Given = {
  /** As the project names it, such as ~/results */
  entry: string;
  /** The same as a complete path */
  path: string;
  /** null if it can't be opened now */
  kind: "folder" | "file" | null;
};

/** Begins what a project calls the files that were attached to messages. Those that it keeps have other names */
export const ATTACHED = "attached/";

/** A file that the user has attached to a message in a project. It belongs to conversations, not to the project */
export type SentFile = {
  /** How the project calls it, such as attached/3f2a9c1e/gaps.csv */
  file: string;
  /** In bytes */
  size: number;
  isImage: boolean;
  /** ISO 8601 */
  attachedAt: string;
  /** The conversation that it came with */
  chatId: string;
};

/** What a project has to do with outside of its own folder */
export type Outside = {
  given: Given[];
  /** The files of the project whose originals have changed since */
  changed: string[];
};

export type GivenEntry = { name: string; path: string; isFolder: boolean; size: number; modifiedAt: string };

/** What is in a folder or a file that is used where it is */
export type GivenView = {
  path: string;
  /** The folder that it is in. null if the project names it itself */
  parent: string | null;
} & (
  | { kind: "folder"; entries: GivenEntry[]; /** How many are left out */ more: number }
  | ({ kind: "file"; size: number; modifiedAt: string } & ShownFile)
);

/** One of the contents that a file has had */
export type FileVersion = {
  /** Counted from 1. In a list of files, it is the newest one */
  version: number;
  /** ISO 8601 */
  updatedAt: string;
  /** The conversation that wrote it. Not set if the user has put it there */
  chatId?: string;
  /** Who wrote it there: the id of the expert, or null for tsukibito */
  expert?: string | null;
  /** The earlier version that the user has brought back as this one */
  restored?: number;
  /** What it was taken from, until somebody writes something else there */
  origins?: Origin[];
  /** Set if the user has had its origins read again */
  readAgain?: true;
  /** Formulas that may miss a row that came with that, such as Summary!B2 */
  mayMiss?: string[];
};

/** How many bytes a file takes: now, and in how many earlier versions */
export type FileRoom = { file: string; now: number; former: number; versions: number };

/** How much room a project takes. What it uses in place doesn't count */
export type ProjectRoom = {
  files: FileRoom[];
  /** Bytes of what is attached in its conversations */
  attached: number;
};

export const nameOf = (file: string): string => file.slice(file.lastIndexOf("/") + 1);

/** Stands where a project has its id, for the results that belong to none. No project can have it */
export const OUTSIDE = "~";

/** One of the results of all conversations. `project` is `OUTSIDE` if it belongs to none */
export type Result = ProjectFile & { project: string };

/** What a conversation has saved in its project, or outside of projects */
export type SavedFile = Pick<ProjectFile, "file" | "version"> & { outside?: true };

/** What became of a file that the user has added. `isNew` is false if the project had the same content already */
export type AddedFile = SavedFile & { isNew: boolean };

/** About how many tokens a project adds to each conversation and request */
export type ProjectShare = {
  goal: number;
  instructions: number;
  /** The list of what it keeps. The files themselves are read when they are needed */
  list: number;
  /** What the project is and how to keep something in it, with the tools for that */
  rest: number;
};

/** A file of a project as the screen shows it */
export type ShownFile = {
  /** null if it isn't text */
  text: string | null;
  /** Whether the end is left out */
  cut: boolean;
};
