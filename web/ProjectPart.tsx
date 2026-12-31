import { useMemo, useState } from "react";
import type { ChatSummary, Models } from "../shared/chat.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { ATTACHED, nameOf, type Project, type ProjectFile } from "../shared/projects.ts";
import { ExpertNote } from "./ExpertNote.tsx";
import { FileView } from "./FileView.tsx";
import { InPlace, lastOf } from "./InPlace.tsx";
import { useTexts } from "./language.ts";
import type { AddPart, Offer, Part } from "./parts.ts";
import { noteLink, readGivenPlace, readNotePlace, type ProjectView } from "./place.ts";
import { FileList, initialFileListView } from "./ProjectFiles.tsx";
import { ProjectTasks } from "./ProjectTasks.tsx";
import { initialListView, RequestList } from "./RequestList.tsx";
import { SentView } from "./SentView.tsx";
import { ProjectTriggers } from "./Triggers.tsx";
import type { Board } from "./useBoard.ts";
import type { Overview } from "./useOverview.ts";

/** What there is of a project. The first one shows if nothing else is chosen */
export const LISTS = ["requests", "tasks", "files", "triggers"] as const;

export const listOf = (view: ProjectView) => LISTS.find((each) => each === view) ?? LISTS[0];

type FilePlace = {
  /** What an expert knows */
  note?: ReturnType<typeof readNotePlace>;
  /** What the project uses where the user has it, as the project names it */
  given?: string;
  /** Whether it came with a message */
  isSent?: boolean;
};

/** Reads which file of a project the address names. */
export function readFile(view: ProjectView, file: string): FilePlace {
  if (view === "knowledge") return { note: readNotePlace(file) };
  const given = readGivenPlace(file);
  return given !== null ? { given } : { isSent: file.startsWith(ATTACHED) };
}

/** What an open file is called */
export function titleOf(view: ProjectView, file: string, files: ProjectFile[] | undefined, chats: ChatSummary[]): string {
  const { note, given, isSent } = readFile(view, file);
  if (note) {
    const notes = chats.flatMap(({ notes = [] }) => notes.flatMap(({ used, learnt }) => [...used, ...learnt]));
    return notes.findLast((each) => each.expert === note.expert && each.file === note.file)?.title ?? note.file;
  }
  if (given !== undefined) return lastOf(given);
  return isSent ? nameOf(file) : (files?.find((each) => each.file === file)?.title ?? file);
}

/** How the user looks at the lists of a project. It stays while they read something of it. */
export function useListViews() {
  const [requests, onRequests] = useState(initialListView);
  const [files, onFiles] = useState(initialFileListView);
  return { requests, onRequests, files, onFiles };
}

type Props = {
  project: Project;
  view: ProjectView;
  /** The open one of what the project keeps */
  file?: string;
  /** What the project keeps. Not set until it is loaded */
  files?: ProjectFile[];
  onFiles: () => Promise<void>;
  views: ReturnType<typeof useListViews>;
  /** The conversation beside it, which its list of threads leaves out */
  talkId?: string | null;
  /** null until the tasks are loaded */
  board: Board | null;
  overview: Overview;
  models: Models | null;
  /** What the user can add to a message from a file */
  offer: Offer;
  onAdd?: AddPart;
  added?: Part[];
  onPoint?: (parts: Part[], goesOn: boolean) => void;
  onTakeOut?: (part: Part) => void;
  problem: Problem | null;
  onChange: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** A file of a project, or a list of what there is of it */
export function ProjectPart(props: Props) {
  const { project, view, file, files, onFiles, views, talkId = null, board, overview, models } = props;
  const { offer, onAdd, added = [], onPoint = () => {}, onTakeOut = () => {}, problem, onChange, onError } = props;
  const { chats } = overview;
  const texts = useTexts();
  const own = useMemo(() => chats.filter((chat) => chat.project === project.id), [chats, project]);

  function renderFile(file: string) {
    const { note, given, isSent } = readFile(view, file);
    if (note) {
      const thread = chats.find(({ id }) => id === note.thread);
      const linkTo = (other: string) => noteLink({ ...note, file: other }, thread);
      return <ExpertNote key={file} note={note} chats={chats} linkTo={linkTo} onError={onError} />;
    }
    if (given !== undefined) {
      return <InPlace key={file} project={project.id} place={given} onFiles={onFiles} onError={onError} />;
    }
    if (isSent) {
      return <SentView key={file} project={project.id} file={file} chats={own} onFiles={onFiles} onError={onError} />;
    }
    return (
      <FileView
        key={file}
        project={project.id}
        file={file}
        known={files?.find((each) => each.file === file)}
        files={files}
        chats={own}
        offer={offer}
        onAdd={project.state === "active" ? onAdd : undefined}
        added={added}
        onPoint={onPoint}
        onTakeOut={onTakeOut}
        onChange={onFiles}
        onError={onError}
      />
    );
  }

  function renderList(list: (typeof LISTS)[number]) {
    if (list === "files") {
      return (
        <FileList
          key={project.id}
          project={project}
          files={files}
          chats={own}
          view={views.files}
          onViewChange={views.onFiles}
          onFiles={onFiles}
          onChange={onChange}
        />
      );
    }
    if (list === "tasks") {
      return board && <ProjectTasks project={project.id} board={board} onChange={onChange} onError={onError} />;
    }
    if (list === "triggers") {
      return (
        <ProjectTriggers
          project={project}
          overview={overview}
          models={models?.options ?? []}
          onChange={onChange}
          onError={onError}
        />
      );
    }
    return (
      <RequestList
        project={project}
        chats={own}
        files={files}
        talkId={talkId}
        view={views.requests}
        onViewChange={views.onRequests}
        onChange={onChange}
        onError={onError}
      />
    );
  }

  return (
    <div className="scroll">
      {problem && (
        <p className="notice error" role="alert">
          {explain(texts, problem)}
        </p>
      )}
      {file ? renderFile(file) : renderList(listOf(view))}
    </div>
  );
}
