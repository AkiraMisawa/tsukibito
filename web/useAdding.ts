import { useEffect, useRef, useState } from "react";
import type { Problem } from "../shared/problems.ts";
import { nameOf, type AddedFile, type Project, type ProjectFile, type SentFile } from "../shared/projects.ts";
import {
  changeProject,
  cleanVersions,
  copyToProject,
  deleteProjectFile,
  keepAttached,
  pinFile,
  readOrigins,
  takeBackCopy,
  toProblem,
} from "./api.ts";
import type { Chosen } from "./chosen.ts";
import { useTexts } from "./language.ts";

/** What has just been done, so that it can be undone */
type Done = {
  copied: AddedFile[];
  /** What the project uses now where it is, or doesn't any more */
  placed: string[];
  stopped: string[];
  /** What the rules were before. null if they haven't changed */
  rules: string | null;
};

type Note = { lines: string[]; undo: Done | null };

const NOTHING: Done = { copied: [], placed: [], stopped: [], rules: null };

type Options = {
  project: Project;
  /** Loads the files again. */
  onFiles: () => Promise<void>;
  /** Loads the project again. */
  onProject: () => Promise<void>;
};

export type Adding = ReturnType<typeof useAdding>;

/** Changes what a project has, and says what became of it. */
export function useAdding({ project, onFiles, onProject }: Options) {
  const texts = useTexts().project.adding;
  const [note, setNote] = useState<Note | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** The name of what can only be used by its path, which the browser doesn't tell */
  const [unknown, setUnknown] = useState<string | null>(null);
  const { id, folders, instructions } = project;
  /** What the project uses in place, also before it is loaded again */
  const used = useRef(folders);
  useEffect(() => void (used.current = folders), [folders]);
  /** Done when nothing is in progress any more. What the user does meanwhile waits for it. */
  const last = useRef<Promise<unknown>>(Promise.resolve());

  async function change(entries: string[]): Promise<void> {
    await changeProject(id, { folders: entries });
    used.current = entries;
  }

  function describe({ copied, placed, stopped, rules }: Done): string[] {
    const count = copied.filter(({ isNew }) => isNew).length;
    const [first] = copied;
    const name = first && nameOf(first.file);
    return [
      ...(copied.length > 1 ? [texts.copiedMany(count, copied.length - count)] : []),
      ...(copied.length === 1 && !first!.isNew ? [texts.known(name!)] : []),
      ...(copied.length === 1 && first!.isNew
        ? [first!.version > 1 ? texts.renewed(name!, first!.version) : texts.copied(name!)]
        : []),
      ...(placed.length > 0 ? [texts.placed(placed.join(", "))] : []),
      ...stopped.map((entry) => texts.stopped(entry)),
      ...(rules === null ? [] : [texts.rulesChanged]),
    ];
  }

  /** Returns whether it worked. `act` notes in `done` what it has reached, also if it fails after that. */
  function run(act: (done: Done) => Promise<string[] | void>): Promise<boolean> {
    const turn = last.current.then(async () => {
      const done: Done = structuredClone(NOTHING);
      setNote({ lines: [texts.busy], undo: null });
      setProblem(null);
      setUnknown(null);
      let lines: string[] | void = undefined;
      let failure: Problem | null = null;
      try {
        lines = await act(done);
      } catch (error) {
        failure = toProblem(error);
      }
      // If this fails, they are loaded again soon.
      await Promise.all([onFiles(), onProject()]).catch(() => {});
      const isUndoable =
        done.copied.some(({ isNew }) => isNew) || done.placed.length + done.stopped.length > 0 || done.rules !== null;
      const said = [...describe(done), ...(lines ?? [])];
      setNote(said.length > 0 ? { lines: said, undo: isUndoable ? done : null } : null);
      setProblem(failure);
      return failure === null;
    });
    last.current = turn;
    return turn;
  }

  async function use(paths: string[], done: Done): Promise<string[]> {
    const known = used.current;
    const added = [...new Set(paths)].filter((path) => !known.includes(path));
    if (added.length > 0) {
      await change([...known, ...added]);
      done.placed.push(...added);
    }
    return paths.filter((path) => known.includes(path)).map((path) => texts.placedAlready(path));
  }

  return {
    note,
    problem,
    unknown,
    /** Copies files, or uses them where they are. Folders are never copied, and what has no place always is. */
    add: async (chosen: Chosen[], inPlace: boolean) => {
      const placed = chosen.filter(({ isFolder, path }) => isFolder || (inPlace && path !== null));
      await run(async (done) => {
        for (const each of chosen) {
          if (!placed.includes(each)) done.copied.push(await copyToProject(id, each.path ?? each.file));
        }
        return use(placed.flatMap(({ path }) => path ?? []), done);
      });
      setUnknown(placed.find(({ path }) => path === null)?.file.name ?? null);
    },
    /** Uses what is at a path. */
    use: (path: string) => run((done) => use([path], done)),
    /** Copies what is at a path. */
    copy: (path: string) => run(async (done) => void done.copied.push(await copyToProject(id, path))),
    /** Copies what came with a message. */
    keep: ({ file, chatId }: SentFile) =>
      run(async (done) => void done.copied.push(await keepAttached(id, chatId, nameOf(file)))),
    stop: (entry: string) =>
      run(async (done) => {
        await change(used.current.filter((each) => each !== entry));
        done.stopped.push(entry);
      }),
    readAgain: ({ file, version, origins = [] }: ProjectFile) =>
      run(async () => {
        const isNew = await readOrigins(id, file, origins.map(({ sheet, path }) => ({ sheet, path })));
        return [isNew ? texts.renewed(nameOf(file), version + 1) : texts.same(nameOf(file))];
      }),
    /** Deletes what the files held before. */
    clean: () =>
      run(async () => {
        await cleanVersions(id);
        return [texts.cleaned];
      }),
    /** Deletes a file with all its versions. */
    remove: ({ file }: ProjectFile) => run(() => deleteProjectFile(id, file)),
    /** Nothing else says so, because the file moves to the others that are pinned. */
    pin: async ({ file, pinned }: ProjectFile) => {
      setProblem(null);
      try {
        await pinFile(id, file, !pinned);
        await onFiles();
      } catch (error) {
        setProblem(toProblem(error));
      }
    },
    changeRules: (rules: string) =>
      run(async (done) => {
        await changeProject(id, { instructions: rules });
        done.rules = instructions;
      }),
    /** Forgets what needs a path. */
    forget: () => setUnknown(null),
    undo: ({ copied, placed, stopped, rules }: Done) =>
      run(async () => {
        if (rules !== null) await changeProject(id, { instructions: rules });
        // The same name can be among them twice. Then its last version goes first.
        for (const each of copied.toReversed()) if (each.isNew) await takeBackCopy(id, each);
        if (placed.length + stopped.length > 0) {
          await change([...used.current.filter((each) => !placed.includes(each)), ...stopped]);
        }
        return [texts.undone];
      }),
  };
}
