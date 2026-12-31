import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import {
  LISTED,
  nameOf,
  type Outside,
  type Project,
  type ProjectFile,
  type ProjectRoom,
  type SentFile,
} from "../shared/projects.ts";
import { explain } from "../shared/problems.ts";
import { normalize, wordsOf } from "../shared/words.ts";
import { fetchOutside, fetchProjectFiles, fetchRoom, fetchSent } from "./api.ts";
import { AddingArea, DropArea } from "./AddingArea.tsx";
import { formatMoment } from "./dates.ts";
import { FilePicture } from "./FilePicture.tsx";
import { useOrigin } from "./fileTexts.ts";
import { lastOf } from "./InPlace.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { usePeople } from "./people.ts";
import { givenLink, projectLink } from "./place.ts";
import { ProjectRules } from "./ProjectRules.tsx";
import { ProjectStorage } from "./ProjectStorage.tsx";
import { RowMenu } from "./RowMenu.tsx";
import { formatSize } from "./size.ts";
import { useAdding, type Adding } from "./useAdding.ts";

const REFRESH_INTERVAL_MS = 2000;
/** What is on a network takes longer, and changes less often */
const OUTSIDE_INTERVAL_MS = 5000;

const ORDERS = ["newest", "name", "largest"] as const;

/** Loads something now and then, and again when asked to. undefined while it loads */
export function useFresh<T>(fetch: () => Promise<T>, interval: number) {
  const [found, setFound] = useState<T>();
  const asked = useRef(0);
  const answered = useRef(0);

  const reload = useCallback(async () => {
    const number = ++asked.current;
    const found = await fetch();
    // An older answer can come later.
    if (number < answered.current) return;
    answered.current = number;
    setFound((now) => (JSON.stringify(now) === JSON.stringify(found) ? now : found));
  }, [fetch]);

  useEffect(() => {
    // If this fails once, the next attempt will do.
    const look = () => void reload().catch(() => {});
    look();
    const timer = setInterval(() => !document.hidden && look(), interval);
    return () => clearInterval(timer);
  }, [reload, interval]);

  return [found, reload] as const;
}

/** What a project keeps, and a way to look again at once. undefined while it loads, or without a project. */
export function useProjectFiles(project: string | null) {
  const fetch = useCallback(async () => (project === null ? undefined : fetchProjectFiles(project)), [project]);
  return useFresh<ProjectFile[] | undefined>(fetch, REFRESH_INTERVAL_MS);
}

/** How the user looks at the files. It stays while they read one of them. */
export type FileListView = {
  words: string;
  order: (typeof ORDERS)[number];
  /** Whether what came with messages is open */
  showsSent: boolean;
};

export const initialFileListView: FileListView = { words: "", order: "newest", showsSent: false };

type ListProps = {
  project: Project;
  files: ProjectFile[] | undefined;
  /** All conversations of the project */
  chats: ChatSummary[];
  view: FileListView;
  onViewChange: (view: FileListView) => void;
  /** Loads the files again. */
  onFiles: () => Promise<void>;
  onChange: () => Promise<void>;
};

/** The files of a project, what it uses where the user has it, and what it remembers */
export function FileList({ project, files, chats, view, onViewChange, onFiles, onChange }: ListProps) {
  const allTexts = useTexts();
  const { adding: texts, ...projectTexts } = allTexts.project;
  const origin = useOrigin();
  const people = usePeople();
  const language = useLanguage();
  const { id, folders, problem } = project;
  const [outside, lookOutside] = useFresh<Outside>(
    // What is used in place can change with the project.
    useCallback(() => fetchOutside(id), [id, folders.join("\n")]),
    OUTSIDE_INTERVAL_MS,
  );
  const [allSent] = useFresh<SentFile[]>(useCallback(() => fetchSent(id), [id]), REFRESH_INTERVAL_MS);
  const [room, setRoom] = useState<ProjectRoom>();
  // If this fails once, the next change will do.
  const measure = useCallback(() => fetchRoom(id).then(setRoom, () => {}), [id]);
  useEffect(() => void (files && allSent && measure()), [files, allSent, measure]);
  const reload = async () => void (await Promise.all([onFiles(), lookOutside(), measure()]));
  const adding = useAdding({ project, onFiles: reload, onProject: onChange });
  const [isAdding, setAdding] = useState(false);
  /** The file whose row the user drags to the pins or away from them */
  const [dragged, setDragged] = useState<ProjectFile | null>(null);
  const [isAimed, setAimed] = useState(false);
  const words = wordsOf(view.words);
  const isWanted = (...parts: string[]) => {
    const text = normalize(parts.join("\n"));
    return words.every((word) => text.includes(word));
  };
  const writerOf = ({ expert }: ProjectFile) => (expert === undefined ? texts.you : people(expert).name);
  const byName = (a: string, b: string) => a.localeCompare(b, language, { numeric: true });
  const wanted = files?.filter((file) => isWanted(file.title, file.file, writerOf(file)));
  /** With all versions */
  const sizes = new Map(room?.files.map(({ file, now, former }) => [file, now + former]));
  const bytesOf = ({ file }: ProjectFile) => sizes.get(file) ?? 0;
  const orders: Record<FileListView["order"], (a: ProjectFile, b: ProjectFile) => number> = {
    newest: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    name: (a, b) => byName(a.title, b.title),
    largest: (a, b) => bytesOf(b) - bytesOf(a),
  };
  const kept = wanted?.filter(({ kind }) => kind === "files").toSorted(orders[view.order]);
  const memory = wanted?.filter(({ kind }) => kind === "memory");
  const given = folders.filter((entry) => isWanted(entry));
  const topicOf = ({ chatId }: SentFile) => chats.find(({ id }) => id === chatId)?.title ?? "";
  const sent = (allSent ?? []).filter((each) => isWanted(nameOf(each.file), topicOf(each)));
  if (view.order === "name") sent.sort((a, b) => byName(nameOf(a.file), nameOf(b.file)));
  if (view.order === "largest") sent.sort((a, b) => b.size - a.size);
  const sizeOf = (bytes: number) => view.order === "largest" && formatSize(bytes, language);
  const isSearching = words.length > 0;
  // What fits a search stands together.
  const pinned = isSearching ? [] : kept?.filter((file) => file.pinned);
  const others = isSearching ? kept : kept?.filter((file) => !file.pinned);
  const isEmpty = kept?.length === 0 && given.length === 0;
  /** Behind how many of the files a line says that nobody is told of the rest */
  const told = view.order === "newest" && !isSearching ? LISTED.files : Infinity;
  // In a browser, a folder needs its path.
  const showsAdding = !problem && (isAdding || adding.unknown !== null);
  const { note } = adding;

  /** For the place where a dragged row gets pinned, or no longer is */
  const receive = (pins: boolean) =>
    dragged && Boolean(dragged.pinned) !== pins
      ? {
          className: isAimed ? "receives aimed" : "receives",
          onDragOver: (event: DragEvent) => {
            event.preventDefault();
            setAimed(true);
          },
          onDragLeave: ({ currentTarget, relatedTarget }: DragEvent) => {
            if (!currentTarget.contains(relatedTarget as Node | null)) setAimed(false);
          },
          onDrop: (event: DragEvent) => {
            event.preventDefault();
            void adding.pin(dragged);
          },
        }
      : {};

  const renderFile = (file: ProjectFile) => (
    <FileRow
      key={file.file}
      project={id}
      file={file}
      writer={writerOf(file)}
      size={sizeOf(bytesOf(file))}
      hasChanged={outside?.changed.includes(file.file) ?? false}
      adding={adding}
      onDrag={(isDragged) => {
        setDragged(isDragged ? file : null);
        setAimed(false);
      }}
    />
  );

  return (
    <>
      <div className="file-tools">
        <div className="find">
          {!problem && (
            <button
              type="button"
              aria-expanded={showsAdding}
              onClick={() => {
                adding.forget();
                setAdding(!showsAdding);
              }}
            >
              {texts.add}
            </button>
          )}
          <input
            type="search"
            value={view.words}
            placeholder={texts.find}
            aria-label={texts.find}
            onChange={({ target }) => onViewChange({ ...view, words: target.value })}
          />
          <select
            aria-label={texts.order}
            value={view.order}
            onChange={({ target }) => onViewChange({ ...view, order: ORDERS.find((each) => each === target.value)! })}
          >
            {ORDERS.map((each) => (
              <option key={each} value={each}>
                {texts.orders[each]}
              </option>
            ))}
          </select>
        </div>
        {showsAdding && (
          <AddingArea
            unknown={adding.unknown}
            onUse={adding.use}
            onCopy={(chosen) => {
              setAdding(false);
              void adding.add(chosen, false);
            }}
          />
        )}
        <div className="added small" aria-live="polite">
          {note && (
            <p>
              <span>
                {note.lines.map((line, index) => (
                  <span key={index}>{line}</span>
                ))}
              </span>
              {note.undo && (
                <button type="button" className="plain" onClick={() => void adding.undo(note.undo!)}>
                  {texts.undo}
                </button>
              )}
            </p>
          )}
        </div>
        {adding.problem && (
          <p className="notice error" role="alert">
            {explain(allTexts, adding.problem)}
          </p>
        )}
      </div>
      {isSearching && isEmpty && memory?.length === 0 && sent.length === 0 && (
        <p className="small">{texts.nothing}</p>
      )}
      {!isSearching && <ProjectRules project={project} onChange={adding.changeRules} />}
      {pinned && kept!.length > 0 && !isSearching && (
        <section {...receive(true)}>
          <h2>{texts.pins}</h2>
          <p className="dim small">{texts.pinsHint}</p>
          {pinned.length > 0 ? <ul>{pinned.map(renderFile)}</ul> : <p className="nothing small dim">{texts.noPins}</p>}
        </section>
      )}
      {!(isSearching && isEmpty) && (
        <section {...receive(false)}>
          <h2>{texts.all}</h2>
          {isEmpty && <p className="nothing small dim">{texts.none}</p>}
          <ul>
            {given.map((entry) => (
              <GivenRow
                key={entry}
                project={id}
                entry={entry}
                known={outside?.given.find((each) => each.entry === entry)}
                adding={problem ? null : adding}
              />
            ))}
            {others?.slice(0, told).map(renderFile)}
            {others && others.length > told && <li className="until small dim">{texts.until(told)}</li>}
            {others?.slice(told).map(renderFile)}
          </ul>
        </section>
      )}
      {!(isSearching && memory?.length === 0) && (
        <section>
          <h2>{projectTexts.memory}</h2>
          <p className="dim small">{projectTexts.memoryHint}</p>
          {memory?.length === 0 && <p className="small">{projectTexts.noMemory}</p>}
          <ul>
            {memory?.map((file) => (
              <li key={file.file}>
                <a className="item" href={projectLink(id, "files", file.file)}>
                  <b>{file.title}</b>
                  <small>{origin(file)}</small>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {sent.length > 0 && (
        <section>
          <details
            open={isSearching || view.showsSent}
            onToggle={({ currentTarget }) => {
              // A search opens it only for as long as it lasts.
              if (!isSearching) onViewChange({ ...view, showsSent: currentTarget.open });
            }}
          >
            <summary>{texts.sent(sent.length)}</summary>
            <p className="dim small">{texts.sentHint}</p>
            <ul>
              {sent.map((each) => (
                <SentRow
                  key={each.file}
                  project={id}
                  sent={each}
                  topic={topicOf(each)}
                  size={sizeOf(each.size)}
                  adding={problem ? null : adding}
                />
              ))}
            </ul>
          </details>
        </section>
      )}
      {room && <ProjectStorage {...room} onClean={problem ? null : async () => void (await adding.clean())} />}
      {!problem && <DropArea onDrop={(chosen, inPlace) => void adding.add(chosen, inPlace)} />}
    </>
  );
}

type FileRowProps = {
  project: string;
  file: ProjectFile;
  writer: string;
  /** Of all its versions, if the user wants to know */
  size: string | false;
  /** Whether the file that it is a copy of is another one by now */
  hasChanged: boolean;
  adding: Adding;
  /** Called when the user begins to drag the row, and when that ends. */
  onDrag: (isDragged: boolean) => void;
};

function FileRow({ project, file, writer, size, hasChanged, adding, onDrag }: FileRowProps) {
  const { adding: texts, version } = useTexts().project;
  const { title } = file;
  const time = useOrigin()({ ...file, expert: undefined });
  const name = nameOf(file.file);
  // A narrow row cuts off the end.
  const facts = [size, name !== title && name, writer, time, file.version > 1 && version(file.version)];
  const about = facts.filter(Boolean).join(" · ");
  return (
    <li
      className="stored"
      draggable
      onDragStart={({ dataTransfer }) => {
        // Nothing else takes it.
        dataTransfer.setData("application/x-tsukibito-file", file.file);
        dataTransfer.effectAllowed = "move";
        onDrag(true);
      }}
      onDragEnd={() => onDrag(false)}
    >
      <a href={projectLink(project, "files", file.file)} draggable={false}>
        <FilePicture name={name} />
        <span>
          <b>{title}</b>
          <small title={about}>{about}</small>
          {hasChanged && <small className="off">{texts.changed}</small>}
        </span>
      </a>
      <button
        type="button"
        className="icon pin"
        aria-label={texts.pinOf(title)}
        aria-pressed={Boolean(file.pinned)}
        title={file.pinned ? texts.unpin : texts.pin}
        onClick={() => void adding.pin(file)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M5.5 2h5M6.5 2v4.5L4 9.5h8L9.5 6.5V2M8 9.5V14" />
        </svg>
      </button>
      <RowMenu
        label={texts.menu(title)}
        items={hasChanged ? [{ text: texts.readAgain, key: "r", onPick: () => void adding.readAgain(file) }] : []}
        onDelete={() => void adding.remove(file)}
      />
    </li>
  );
}

type SentRowProps = {
  project: string;
  sent: SentFile;
  /** The title of the conversation */
  topic: string;
  size: string | false;
  /** null if the project can't be changed */
  adding: Adding | null;
};

function SentRow({ project, sent, topic, size, adding }: SentRowProps) {
  const texts = useTexts().project.adding;
  const language = useLanguage();
  const name = nameOf(sent.file);
  const about = [size, formatMoment(sent.attachedAt, language), topic].filter(Boolean).join(" · ");
  return (
    <li className="stored">
      <a href={projectLink(project, "files", sent.file)}>
        <FilePicture name={name} />
        <span>
          <b>{name}</b>
          <small title={about}>{about}</small>
        </span>
      </a>
      {adding && (
        <RowMenu label={texts.menu(name)} items={[{ text: texts.keep, key: "k", onPick: () => void adding.keep(sent) }]} />
      )}
    </li>
  );
}

type GivenRowProps = {
  project: string;
  /** As the project names it */
  entry: string;
  /** undefined until somebody has looked */
  known: Outside["given"][number] | undefined;
  /** null if the project can't be changed */
  adding: Adding | null;
};

function GivenRow({ project, entry, known, adding }: GivenRowProps) {
  const texts = useTexts().project.adding;
  const name = lastOf(entry);
  const isFolder = known?.kind ? known.kind === "folder" : !/\.\w{1,5}$/.test(name);
  const items = [
    ...(known?.kind === "file" ? [{ text: texts.copy, key: "c", onPick: () => void adding!.copy(known.path) }] : []),
    { text: texts.stop, key: "s", onPick: () => void adding!.stop(entry) },
  ];
  return (
    <li className="stored">
      <a href={givenLink(project, entry)}>
        <FilePicture name={name} isFolder={isFolder} inPlace />
        <span>
          <b>{name}</b>
          <small title={entry}>{texts.inPlace(entry)}</small>
          {known?.kind === null && <small className="off">{texts.away}</small>}
        </span>
      </a>
      {adding && <RowMenu label={texts.menu(name)} items={items} />}
    </li>
  );
}
