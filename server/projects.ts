import {
  constants,
  copyFileSync,
  globSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
  type Stats,
} from "node:fs";
import { extname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parse } from "yaml";
import { z } from "zod";
import { changeLook, isDiagram, type ChosenLook, type LookChange } from "../shared/diagram.ts";
import { efforts } from "../shared/effort.ts";
import {
  nameOf,
  notifyRequests,
  OUTSIDE,
  type AddedFile,
  type FileRoom,
  type FileVersion,
  type Given,
  type Origin,
  type Project,
  type ProjectDraft,
  type ProjectFile,
  type ProjectState,
  type Result,
  type SavedFile,
} from "../shared/projects.ts";
import { isDeck } from "../shared/slides.ts";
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
/** Who wrote what, and what the user has chosen for it. It is not in the files, because they can have any format */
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

/** What the user has chosen for a file. It stays when the file gets a new version */
type Choices = Pick<ProjectFile, "pinned" | "look">;

/** What the app notes about a file */
type FileNote = Source & Choices & {
  /** What it was before, from the first version on. `gone` stands for those that the user has deleted */
  earlier?: (Source & Pick<FileVersion, "updatedAt"> & { gone?: true })[];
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

/** A file of the user, of which a project gets a copy. `origin` is set if the app can look at it later */
export type Adding = {
  name: string;
  content: { bytes: Uint8Array } | { path: string };
  origin?: Origin;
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
  /** The folder of the results that belong to no project */
  readonly outside: string;
  /** By path. `stamp` tells whether the file is still the same */
  readonly #titles = new Map<string, { stamp: string; title: string | undefined }>();

  constructor(home: string) {
    this.#home = home;
    this.outside = join(home, "outside");
    // Commands may read it, also before there is anything in it.
    mkdirSync(this.outside, { recursive: true });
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

  /** Those in which work goes on */
  active(): Project[] {
    return this.list().filter(({ state, problem }) => state === "active" && !problem);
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

  /** The folders and files that it uses in place, as the project names them and as complete paths */
  given(id: string): Pick<Given, "entry" | "path">[] {
    return this.#read(id).folders.map((entry) => ({ entry, path: resolvePath(entry, this.#home) }));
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

  /** What is kept in a project, or outside of projects, newest first */
  files(id: string): ProjectFile[] {
    const directory = this.#place(id);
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
          return [{ file, kind, title: this.#titleIn(path, file, stat) ?? name, ...newest(stat.mtime, sources[file]), ...choicesOf(sources[file]) }];
        });
    });
    return files.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** What was made anywhere, newest first, but for what is in the archive */
  results(): Result[] {
    const inUse = this.list().flatMap(({ id, state }) => (state === "archived" ? [] : [id]));
    const all = [OUTSIDE, ...inUse].flatMap((project) =>
      this.files(project).flatMap((file) => (file.kind === "files" ? [{ ...file, project }] : [])),
    );
    return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** The place of one of the files above, or of one of its versions */
  locate(id: string, file: string, version?: number): string {
    const directory = this.#place(id);
    const place = join(directory, file);
    const isKept = KINDS.some((kind) => isInside(place, join(directory, kind)));
    if (!isKept || !statSync(place, { throwIfNoEntry: false })?.isFile()) {
      throw new UserError("note-not-found", file, 404);
    }
    const { earlier = [] } = this.#sources(directory)[file] ?? {};
    if (version === undefined || version === earlier.length + 1) return place;
    if (!earlier[version - 1] || earlier[version - 1]!.gone) throw new UserError("note-not-found", `${file} (${version})`, 404);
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

  /** All versions of a file that are still there, newest first */
  versions(id: string, file: string): FileVersion[] {
    const { mtime } = statSync(this.locate(id, file));
    const note = this.#sources(this.#place(id))[file];
    const earlier = (note?.earlier ?? [])
      .map((each, index) => ({ ...each, version: index + 1 }))
      .filter(({ gone }) => !gone);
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
    if (id === OUTSIDE && kind === "memory") throw new Error("Only a project has a memory");
    // What an expert has in a folder of its own is not a file of the user, and may soon be gone.
    const lasting = origins?.filter(({ path }) => !isInside(path, this.#home)) ?? [];
    const source: Source = { ...others, ...(lasting.length > 0 && { origins: lasting }) };
    const directory = this.#place(id);
    const file = `${kind}/${name}`;
    const target = join(directory, kind, name);
    const former = statSync(target, { throwIfNoEntry: false });
    // Another request may have written it since this one began.
    if (!replace && former) {
      throw new Error(`${file} exists. Read it first, then set replace or choose another name`);
    }
    const sources = this.#sources(directory);
    const { earlier = [], pinned, look, ...formerSource } = sources[file] ?? {};
    if (updatedAt && former?.mtime.toISOString() !== updatedAt) {
      throw new UserError("note-changed", file, 409);
    }
    mkdirSync(join(directory, kind), { recursive: true });
    const next = `${target}.tmp`;
    // On a Mac, a copy takes no room until one of the two changes.
    if ("path" in content) copyFileSync(content.path, next, constants.COPYFILE_FICLONE);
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
    const note = { ...source, ...choicesOf(sources[file]), ...(earlier.length > 0 && { earlier }) };
    this.#saveSources(directory, { ...sources, [file]: note });
    renameSync(next, target);
    return { file, version: earlier.length + 1, ...(id === OUTSIDE && { outside: true }) };
  }

  /**
   * Keeps a copy of a file of the user. The same content isn't kept twice, and another one under the
   * same name is a new version.
   */
  addCopy(id: string, { name, content, origin }: Adding): AddedFile {
    const files = this.files(id).filter(({ kind }) => kind === "files");
    const size = "path" in content ? statSync(content.path).size : content.bytes.length;
    const same = files.find(({ file }) => {
      const path = this.locate(id, file);
      if (statSync(path).size !== size) return false;
      return readFileSync(path).equals("path" in content ? readFileSync(content.path) : content.bytes);
    });
    if (same) return { file: same.file, version: same.version, isNew: false };
    const wanted = toFileName(name);
    // Two names that differ only in this are the same file on Windows and on a Mac.
    const known = files.find(({ file }) => file.toLowerCase() === `files/${wanted}`.toLowerCase());
    const saved = this.keep(id, {
      ...{ kind: "files", name: known ? nameOf(known.file) : wanted, content, replace: true },
      ...(origin && { origins: [origin] }),
    });
    return { ...saved, isNew: true };
  }

  /** Undoes `addCopy`, unless somebody has saved something else there since. */
  takeBack(id: string, { file, version }: SavedFile): void {
    const target = this.locate(id, file);
    const directory = this.#place(id);
    const sources = this.#sources(directory);
    const { earlier: all = [] } = sources[file] ?? {};
    const earlier = [...all];
    if (version !== earlier.length + 1) throw new UserError("note-changed", file, 409);
    const former = earlier.pop();
    if (!former) return this.remove(id, file);
    if (former.gone) throw new UserError("note-changed", file, 409);
    const kept = join(directory, VERSIONS, file, String(earlier.length + 1));
    const { updatedAt, ...source } = former;
    copyFileSync(kept, `${target}.tmp`);
    utimesSync(`${target}.tmp`, new Date(updatedAt), new Date(updatedAt));
    renameSync(`${target}.tmp`, target);
    const note = { ...source, ...choicesOf(sources[file]), ...(earlier.length > 0 && { earlier }) };
    this.#saveSources(directory, { ...sources, [file]: note });
    rmSync(kept);
  }

  /** How much room each file takes */
  rooms(id: string): FileRoom[] {
    const directory = this.#place(id);
    const sources = this.#sources(directory);
    const sizeOf = (path: string) => statSync(path, { throwIfNoEntry: false })?.size ?? 0;
    return this.files(id).map(({ file }) => {
      const former = (sources[file]?.earlier ?? []).flatMap(({ gone }, index) =>
        gone ? [] : sizeOf(join(directory, VERSIONS, file, String(index + 1))),
      );
      const sum = former.reduce((sum, size) => sum + size, 0);
      return { file, now: sizeOf(join(directory, file)), former: sum, versions: former.length };
    });
  }

  /** Deletes all earlier versions. The newest ones keep their numbers, which conversations name. */
  clean(id: string): void {
    const directory = this.#place(id);
    const notes = Object.entries(this.#sources(directory)).map(([file, { earlier, ...note }]) => {
      const gone = earlier?.map((each) => ({ ...each, gone: true as const }));
      return [file, { ...note, ...(gone && { earlier: gone }) }] as const;
    });
    this.#saveSources(directory, Object.fromEntries(notes));
    rmSync(join(directory, VERSIONS), { recursive: true, force: true });
  }

  /** Whether every conversation knows of a file from the beginning, also when it is old */
  pin(id: string, file: string, pinned: boolean): void {
    this.locate(id, file);
    const directory = this.#place(id);
    const sources = this.#sources(directory);
    const { pinned: _, ...note } = sources[file] ?? {};
    this.#saveSources(directory, { ...sources, [file]: { ...note, ...(pinned && { pinned }) } });
  }

  /** How the user wants to see a diagram */
  changeLook(id: string, file: string, change: LookChange): ChosenLook {
    this.locate(id, file);
    const directory = this.#place(id);
    const sources = this.#sources(directory);
    const look = changeLook(sources[file]?.look, change);
    this.#saveSources(directory, { ...sources, [file]: { ...sources[file], look } });
    return look;
  }

  /** `look` is null for the usual one. */
  putLookBack(id: string, file: string, look: ChosenLook | null): void {
    this.locate(id, file);
    const directory = this.#place(id);
    const sources = this.#sources(directory);
    const { look: _, ...note } = sources[file] ?? {};
    this.#saveSources(directory, { ...sources, [file]: { ...note, ...(look && { look }) } });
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
    const { origins = [] } = this.#sources(this.#place(id))[file] ?? {};
    return origins.filter(({ sheet }) => sheet !== undefined);
  }

  /** For when the origins of a file have changed, but not what the file has from them. */
  noteOrigins(id: string, file: string, origins: Origin[], updatedAt: string): void {
    const { mtime } = statSync(this.locate(id, file));
    if (mtime.toISOString() !== updatedAt) throw new UserError("note-changed", file, 409);
    const directory = this.#place(id);
    const sources = this.#sources(directory);
    this.#saveSources(directory, { ...sources, [file]: { ...sources[file], origins } });
  }

  remove(id: string, file: string): void {
    rmSync(this.locate(id, file));
    const directory = this.#place(id);
    rmSync(join(directory, VERSIONS, file), { recursive: true, force: true });
    const { [file]: _, ...others } = this.#sources(directory);
    this.#saveSources(directory, others);
  }

  /** What a file calls itself. The list is asked for all the time, so a file is read again only after a change. */
  #titleIn(path: string, file: string, { mtimeMs, size }: Stats): string | undefined {
    const hasHeading = /\.md$/i.test(file) || isDiagram(file) || isDeck(file);
    const read = hasHeading ? titleOf : isPage(file) ? titleOfPage : undefined;
    if (!read) return undefined;
    const known = this.#titles.get(path);
    const stamp = `${mtimeMs} ${size}`;
    if (known?.stamp === stamp) return known.title;
    const title = read(file, readFileSync(path, "utf8"));
    this.#titles.set(path, { stamp, title });
    return title;
  }

  /** Where something is kept. Unlike a project, the place for what belongs to none is always there */
  #place(id: string): string {
    return id === OUTSIDE ? this.outside : this.#folder(id);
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

const choicesOf = ({ pinned, look }: FileNote = {}): Choices => ({ ...(pinned && { pinned }), ...(look && { look }) });

function newest(changedAt: Date, { earlier = [], pinned: _, look: _look, ...source }: FileNote = {}): FileVersion {
  return { ...source, version: earlier.length + 1, updatedAt: changedAt.toISOString() };
}

function parseHeader(header: string): unknown {
  try {
    return parse(header) ?? {};
  } catch (error) {
    throw new UserError("project-invalid", (error as Error).message);
  }
}

const FORBIDDEN = /[\\/:*?"<>|\p{Cc}]/gu;
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
const MAX_NAME_LENGTH = 100;

/** The name for a file of the user, which may come from a system that allows more */
function toFileName(given: string): string {
  // A Mac can write a letter and its mark as two characters.
  const name = given.normalize("NFC").replace(FORBIDDEN, "_").replace(/^[. ]+|[. ]+$/g, "");
  const ending = extname(name).slice(0, MAX_NAME_LENGTH / 2);
  const start = name.slice(0, name.length - ending.length).slice(0, MAX_NAME_LENGTH - ending.length - 1);
  const whole = `${start}${ending}`;
  return DEVICE.test(whole) || whole === "" ? `_${whole}` : whole;
}

/** Only names that every system can have, right in the folder */
function checkName(name: string, kind: ProjectFile["kind"]): void {
  const isPlain = name.search(FORBIDDEN) === -1 && !/^[. ]|[. ]$/.test(name) && name.length <= MAX_NAME_LENGTH;
  const isDevice = DEVICE.test(name);
  if (!isPlain || isDevice || name === "") throw new Error(`"${name}" can't be the name of a file`);
  if (kind === "memory" && !name.endsWith(".md")) throw new Error("Names in the memory end with .md");
}
