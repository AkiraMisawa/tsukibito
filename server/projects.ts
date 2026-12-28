import {
  copyFileSync,
  globSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parse } from "yaml";
import { z } from "zod";
import { efforts } from "../shared/effort.ts";
import {
  notifyRequests,
  type FileVersion,
  type Origin,
  type Project,
  type ProjectDraft,
  type ProjectFile,
  type ProjectState,
  type SavedFile,
} from "../shared/projects.ts";
import { isMissingFile, toProblem, UserError } from "./errors.ts";
import { FRONT_MATTER, withFrontMatter } from "./experts.ts";
import {
  decodeText,
  readIfExists,
  removeFolder,
  resolvePath,
  writeJson,
  writeText,
} from "./files.ts";
import { idFrom } from "./ids.ts";
import { titleOf } from "./notes.ts";
import { isPage, titleOfPage } from "./pages.ts";
import { isInside } from "./permissions.ts";
import { addressesSchema, toRepository, type Repository } from "./repositoryAddress.ts";

const PROFILE = "PROJECT.md";
const KINDS = ["memory", "files"] as const;
/** Who wrote what. It is not in the files, because they can have any format */
const SOURCES = ".sources.json";
/** What was replaced, in one folder per file. The names are the numbers of the versions */
const VERSIONS = ".versions";
/** Not in the profile, because it says nothing about the project itself */
const STATE = ".state.json";

const fields = {
  name: z.string().trim().min(1),
  goal: z.string().trim(),
  experts: z.array(z.string().min(1)),
  repositories: addressesSchema,
  folders: z.array(z.string().trim().min(1)),
  model: z.string().min(1).nullable(),
  effort: z.enum(efforts).nullable(),
  managerModel: z.string().min(1).nullable(),
  managerEffort: z.enum(efforts).nullable(),
  notify: z.boolean(),
  notifyManager: z.boolean(),
  notifyRequests: z.enum(notifyRequests),
  resumeAfterLimit: z.boolean(),
};

const settingsSchema = z.strictObject({
  name: fields.name,
  goal: fields.goal.default(""),
  experts: fields.experts.default([]),
  repositories: fields.repositories.default([]),
  folders: fields.folders.default([]),
  model: fields.model.default(null),
  effort: fields.effort.default(null),
  managerModel: fields.managerModel.default(null),
  managerEffort: fields.managerEffort.default(null),
  notify: fields.notify.default(true),
  notifyManager: fields.notifyManager.default(true),
  notifyRequests: fields.notifyRequests.default("all"),
  resumeAfterLimit: fields.resumeAfterLimit.default(true),
});
/** What a project has of which nothing is known. Its file only has what is different */
const NOTHING = { ...settingsSchema.parse({ name: "?" }), instructions: "" };

const instructions = z.string().trim();

export const projectSchema = settingsSchema.extend({ instructions: instructions.default("") });
/** Without the defaults, so that what isn't named stays as it is */
export const projectChangeSchema = z.strictObject({ ...fields, instructions }).partial();

/** A project as the server uses it. The paths of the folders are complete */
export type ProjectProfile = Omit<Project, "repositories" | "state" | "problem"> & { repositories: Repository[] };

/** Empty for what the user has written */
type Source = Omit<FileVersion, "version" | "updatedAt">;

/** What the app notes about a file */
type FileNote = Source & {
  /** What it was before, from the first version on */
  earlier?: (Source & Pick<FileVersion, "updatedAt">)[];
};

/** What to keep in a project */
export type Keeping = Source & {
  kind: ProjectFile["kind"];
  name: string;
  /** What to write, or the path of a file to copy */
  content: { text: string } | { bytes: Uint8Array } | { path: string };
  /** Whether it may take the place of another file */
  replace: boolean;
  /** When what it was made from was saved. Nothing is kept if somebody has saved something since */
  updatedAt?: string;
  /** Goes on with the newest version if that is also from the user, instead of adding one */
  goesOn?: boolean;
};

/**
 * The projects of the user, and which conversations belong to them. The folders are read every
 * time, so edits by hand take effect at once.
 */
export class Projects {
  readonly #directory: string;
  readonly #home: string;
  readonly #chatsPath: string;
  /** The id of the project by the id of the conversation */
  readonly #chats: Map<string, string>;

  constructor(home: string) {
    this.#home = home;
    this.#directory = join(home, "projects");
    this.#chatsPath = join(home, "project-chats.json");
    this.#chats = new Map(Object.entries(JSON.parse(readIfExists(this.#chatsPath) ?? "{}")));
  }

  /** By name. Includes projects that can't be read, with the reason. */
  list(): Project[] {
    const projects = this.#ids().map((id): Project => {
      const place = { id, directory: join(this.#directory, id), state: this.stateOf(id) };
      try {
        return { ...place, ...this.#read(id), problem: null };
      } catch (error) {
        return { ...place, ...NOTHING, name: id, problem: toProblem(error) };
      }
    });
    return projects.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Throws the reason if the project doesn't exist or can't be read. */
  get(id: string): ProjectProfile {
    const { folders, repositories, ...project } = this.#read(id);
    const directory = this.#folder(id);
    return {
      ...project,
      id,
      directory,
      folders: folders.map((path) => resolvePath(path, this.#home)),
      repositories: repositories.map((address) => toRepository(address, this.#home)),
    };
  }

  has(id: string): boolean {
    return this.#ids().includes(id);
  }

  /** Whether an expert may be asked in a project. tsukibito itself, as null, always may. */
  includes(id: string, expert: string | null): boolean {
    const { experts } = this.#read(id);
    return expert === null || experts.length === 0 || experts.includes(expert);
  }

  /** Returns the id. */
  add(draft: ProjectDraft): string {
    // A project whose folder is gone can still have conversations.
    const id = idFrom(draft.name, "project", [...this.#ids(), ...this.#chats.values()]);
    this.#write(id, draft);
    return id;
  }

  change(id: string, change: Partial<ProjectDraft>): void {
    this.#write(id, { ...this.#read(id), ...change });
  }

  stateOf(id: string): ProjectState {
    return JSON.parse(readIfExists(join(this.#folder(id), STATE)) ?? "{}").state ?? "active";
  }

  setState(id: string, state: ProjectState): void {
    writeJson(join(this.#folder(id), STATE), { state });
  }

  /** Whether a conversation belongs to a project in which nothing goes on */
  isPaused(chatId: string): boolean {
    const id = this.of(chatId);
    return id !== undefined && this.stateOf(id) !== "active";
  }

  /** Deletes the folder with everything in it. Delete its conversations first. */
  delete(id: string): Promise<void> {
    return removeFolder(this.#folder(id));
  }

  /** The project that a conversation belongs to. Projects whose folder is gone don't count. */
  of(chatId: string): string | undefined {
    const id = this.#chats.get(chatId);
    return id !== undefined && this.has(id) ? id : undefined;
  }

  /** The same for all conversations at once */
  ofAll(): Map<string, string> {
    const ids = new Set(this.#ids());
    return new Map([...this.#chats].filter(([, id]) => ids.has(id)));
  }

  chatsOf(id: string): string[] {
    return [...this.#chats].flatMap(([chatId, project]) => (project === id ? chatId : []));
  }

  addChat(chatId: string, id: string): void {
    this.#folder(id);
    this.#chats.set(chatId, id);
    this.#saveChats();
  }

  /** Moves conversations into a project, or out of theirs. */
  assign(chatIds: string[], id: string | null): void {
    if (id !== null) this.#folder(id);
    for (const chatId of chatIds) {
      if (id === null) this.#chats.delete(chatId);
      else this.#chats.set(chatId, id);
    }
    this.#saveChats();
  }

  forgetChat(chatId: string): void {
    if (this.#chats.delete(chatId)) this.#saveChats();
  }

  /** What is kept in a project, newest first */
  files(id: string): ProjectFile[] {
    const directory = this.#folder(id);
    const sources = this.#sources(directory);
    const files = KINDS.flatMap((kind) => {
      const folder = join(directory, kind);
      return globSync(kind === "memory" ? "*.md" : "**/*", { cwd: folder })
        .map((path) => ({ kind, name: path.replaceAll("\\", "/"), path: join(folder, path) }))
        .filter(({ name, path }) => !/(^|\/)\./.test(name) && isInside(path, folder))
        .flatMap(({ name, path }): ProjectFile[] => {
          const stat = statSync(path, { throwIfNoEntry: false });
          if (!stat?.isFile()) return [];
          const file = `${kind}/${name}`;
          const readTitle = /\.md$/i.test(name) ? titleOf : isPage(name) ? titleOfPage : undefined;
          const title = readTitle?.(file, readFileSync(path, "utf8")) ?? name;
          return [{ file, kind, title, ...newest(stat.mtime, sources[file]) }];
        });
    });
    return files.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** The place of one of the files above, or of one of its versions */
  locate(id: string, file: string, version?: number): string {
    const directory = this.#folder(id);
    const place = join(directory, file);
    const isKept = KINDS.some((kind) => isInside(place, join(directory, kind)));
    if (!isKept || !statSync(place, { throwIfNoEntry: false })?.isFile()) {
      throw new UserError("note-not-found", file, 404);
    }
    const { earlier = [] } = this.#sources(directory)[file] ?? {};
    if (version === undefined || version === earlier.length + 1) return place;
    if (!earlier[version - 1]) throw new UserError("note-not-found", `${file} (${version})`, 404);
    return join(directory, VERSIONS, file, String(version));
  }

  /** null for a file that isn't text */
  read(id: string, file: string, version?: number): string | null {
    return decodeText(readFileSync(this.locate(id, file, version)));
  }

  /** A file as it is */
  readBytes(id: string, file: string, version?: number): { bytes: Buffer; updatedAt: string } {
    const path = this.locate(id, file, version);
    return { bytes: readFileSync(path), updatedAt: statSync(path).mtime.toISOString() };
  }

  /** A file with another text in place of a part of it. Doesn't save it */
  replacePart(id: string, file: string, part: string, content: string): string {
    const bytes = readFileSync(this.locate(id, file));
    const text = decodeText(bytes);
    if (text === null) throw new Error("This file isn't text");
    if (!Buffer.from(text).equals(bytes)) throw new Error("This file has another encoding. Save it as a whole");
    // Models write lines without the ends that they have on Windows.
    const write = (lines: string) =>
      text.includes("\r\n") ? lines.replace(/\r?\n/g, "\r\n") : lines;
    return replaceOnce(text, write(part), write(content));
  }

  /** All versions of a file, newest first */
  versions(id: string, file: string): FileVersion[] {
    const { mtime } = statSync(this.locate(id, file));
    const note = this.#sources(this.#folder(id))[file];
    const earlier = (note?.earlier ?? []).map((each, index) => ({ ...each, version: index + 1 }));
    return [newest(mtime, note), ...earlier.reverse()];
  }

  /** Saves what the user has corrected by hand. `updatedAt` is that of the file that they have seen. */
  correct(id: string, file: string, text: string, updatedAt: string): void {
    const bytes = readFileSync(this.locate(id, file));
    const former = decodeText(bytes);
    if (former === null) throw new UserError("bad-request");
    const lines = former.includes("\r\n") ? text.replace(/\r?\n/g, "\r\n") : text;
    // Without the mark in front, Excel reads UTF-8 as the encoding that a CSV in Japanese had before.
    const content = Buffer.from(former).equals(bytes) ? lines : `\uFEFF${lines}`;
    const [kind, name] = file.split("/") as [ProjectFile["kind"], string];
    this.keep(id, { kind, name, content: { text: content }, replace: true, updatedAt });
  }

  /** Keeps something for everybody who works on the project. What it replaces stays as a version. */
  keep(id: string, { kind, name, content, replace, updatedAt, goesOn, origins, ...others }: Keeping): SavedFile {
    checkName(name, kind);
    // What an expert has in a folder of its own is not a file of the user, and may soon be gone.
    const lasting = origins?.filter(({ path }) => !isInside(path, this.#home)) ?? [];
    const source: Source = { ...others, ...(lasting.length > 0 && { origins: lasting }) };
    const directory = this.#folder(id);
    const file = `${kind}/${name}`;
    const target = join(directory, kind, name);
    const former = statSync(target, { throwIfNoEntry: false });
    // Another request may have written it since this one began.
    if (!replace && former) {
      throw new Error(`${file} exists. Read it first, then set replace or choose another name`);
    }
    const sources = this.#sources(directory);
    const { earlier = [], ...formerSource } = sources[file] ?? {};
    if (updatedAt && former?.mtime.toISOString() !== updatedAt) {
      throw new UserError("note-changed", file, 409);
    }
    mkdirSync(join(directory, kind), { recursive: true });
    const next = `${target}.tmp`;
    if ("path" in content) copyFileSync(content.path, next);
    else writeFileSync(next, "text" in content ? content.text : content.bytes);

    const isSameWork = goesOn && isDeepStrictEqual(formerSource, source);
    // The same content again is no new version.
    if (former && !isSameWork && !readFileSync(target).equals(readFileSync(next))) {
      earlier.push({ ...formerSource, updatedAt: former.mtime.toISOString() });
      const folder = join(directory, VERSIONS, file);
      mkdirSync(folder, { recursive: true });
      copyFileSync(target, join(folder, String(earlier.length)));
    }
    // Before the file itself, so that a crash in between loses nothing.
    const note = { ...source, ...(earlier.length > 0 && { earlier }) };
    this.#saveSources(directory, { ...sources, [file]: note });
    renameSync(next, target);
    return { file, version: earlier.length + 1 };
  }

  /** Brings an earlier version back for the user, as the newest one. */
  restore(id: string, file: string, version: number): void {
    const path = this.locate(id, file, version);
    const [kind, name] = file.split("/") as [ProjectFile["kind"], string];
    const { origins } = this.versions(id, file).find((each) => each.version === version)!;
    this.keep(id, { kind, name, content: { path }, replace: true, restored: version, origins });
  }

  /** The files that the sheets of a spreadsheet were filled from */
  sheetOrigins(id: string, file: string): Origin[] {
    const { origins = [] } = this.#sources(this.#folder(id))[file] ?? {};
    return origins.filter(({ sheet }) => sheet !== undefined);
  }

  /** For when the origins of a file have changed, but not what the file has from them. */
  noteOrigins(id: string, file: string, origins: Origin[], updatedAt: string): void {
    const { mtime } = statSync(this.locate(id, file));
    if (mtime.toISOString() !== updatedAt) throw new UserError("note-changed", file, 409);
    const directory = this.#folder(id);
    const sources = this.#sources(directory);
    this.#saveSources(directory, { ...sources, [file]: { ...sources[file], origins } });
  }

  remove(id: string, file: string): void {
    rmSync(this.locate(id, file));
    const directory = this.#folder(id);
    rmSync(join(directory, VERSIONS, file), { recursive: true, force: true });
    const { [file]: _, ...others } = this.#sources(directory);
    this.#saveSources(directory, others);
  }

  #ids(): string[] {
    try {
      return readdirSync(this.#directory, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
        .map(({ name }) => name);
    } catch (error) {
      if (isMissingFile(error)) return [];
      throw error;
    }
  }

  /** Throws if there is no such project. The id can come from an address. */
  #folder(id: string): string {
    if (!this.has(id)) throw new UserError("project-not-found", undefined, 404);
    return join(this.#directory, id);
  }

  #read(id: string): ProjectDraft {
    const profile = readIfExists(join(this.#folder(id), PROFILE));
    if (profile === null) throw new UserError("project-invalid", `${PROFILE} is missing`);
    const [, header = "", instructions = ""] = FRONT_MATTER.exec(profile) ?? [];
    const settings = settingsSchema.safeParse(parseHeader(header));
    if (!settings.success) throw new UserError("project-invalid", z.prettifyError(settings.error));
    return { ...settings.data, instructions: instructions.trim() };
  }

  #write(id: string, { instructions, ...settings }: ProjectDraft): void {
    const directory = join(this.#directory, id);
    mkdirSync(directory, { recursive: true });
    const chosen = Object.entries(settings).filter(
      ([key, value]) => !isDeepStrictEqual(value, NOTHING[key as keyof ProjectDraft]),
    );
    writeText(join(directory, PROFILE), withFrontMatter(Object.fromEntries(chosen), instructions));
  }

  #sources(directory: string): Record<string, FileNote> {
    return JSON.parse(readIfExists(join(directory, SOURCES)) ?? "{}");
  }

  #saveSources(directory: string, sources: Record<string, FileNote>): void {
    writeJson(join(directory, SOURCES), sources);
  }

  #saveChats(): void {
    writeJson(this.#chatsPath, Object.fromEntries(this.#chats));
  }
}

/** Puts another text in place of a part that has to be there exactly once. */
export function replaceOnce(text: string, part: string, content: string): string {
  const [before, after, ...more] = text.split(part);
  if (after === undefined) throw new Error("The part is not in the file. Read the file again");
  if (more.length > 0) throw new Error("The part is there more than once. Take more of the text around it");
  return before + content + after;
}

function newest(changedAt: Date, { earlier = [], ...source }: FileNote = {}): FileVersion {
  return { ...source, version: earlier.length + 1, updatedAt: changedAt.toISOString() };
}

function parseHeader(header: string): unknown {
  try {
    return parse(header) ?? {};
  } catch (error) {
    throw new UserError("project-invalid", (error as Error).message);
  }
}

/** Only names that every system can have, right in the folder */
function checkName(name: string, kind: ProjectFile["kind"]): void {
  const isPlain = !/[\\/:*?"<>|\p{Cc}]|^[. ]|[. ]$/u.test(name) && name.length <= 100;
  const isDevice = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name);
  if (!isPlain || isDevice || name === "") throw new Error(`"${name}" can't be the name of a file`);
  if (kind === "memory" && !name.endsWith(".md")) throw new Error("Names in the memory end with .md");
}
