import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import type { Project, ProjectFile, ShownFile } from "../shared/projects.ts";
import {
  changeProject,
  deleteProjectFile,
  fetchProjectFile,
  fetchProjectFiles,
  projectCopyLink,
} from "./api.ts";
import { formatMoment } from "./dates.ts";
import { EntryList } from "./EntryList.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { NoteText } from "./NoteText.tsx";
import { usePeople } from "./people.ts";
import { chatLink, projectLink } from "./place.ts";

const CsvView = lazy(() => import("./CsvView.tsx"));

const REFRESH_INTERVAL_MS = 2000;

/** What a project keeps, and a way to look again at once. undefined while it loads. */
export function useProjectFiles(project: string) {
  const [files, setFiles] = useState<ProjectFile[]>();

  const reload = useCallback(async () => {
    const found = await fetchProjectFiles(project);
    setFiles((now) => (JSON.stringify(now) === JSON.stringify(found) ? now : found));
  }, [project]);

  useEffect(() => {
    // If this fails once, the next attempt will do.
    const look = () => void reload().catch(() => {});
    look();
    const timer = setInterval(() => !document.hidden && look(), REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [reload]);

  return [files, reload] as const;
}

type ListProps = {
  project: Project;
  files: ProjectFile[] | undefined;
  onChange: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** What the work has made, what the user has given to it, and what it remembers */
export function FileList({ project, files, onChange, onError }: ListProps) {
  const texts = useTexts().project;
  const { folders, problem } = project;

  async function changeFolders(folders: string[]): Promise<boolean> {
    try {
      await changeProject(project.id, { folders });
      await onChange();
      return true;
    } catch (error) {
      onError(error);
      return false;
    }
  }

  const list = (kind: ProjectFile["kind"], nothing: string) => {
    const own = files?.filter((file) => file.kind === kind);
    if (own?.length === 0) return <p className="small">{nothing}</p>;
    return (
      <ul>
        {own?.map((file) => (
          <li key={file.file}>
            <a className="item" href={projectLink(project.id, "files", file.file)}>
              <b>{file.title}</b>
              <Origin file={file} />
            </a>
          </li>
        ))}
      </ul>
    );
  };

  return (
    <>
      <section>
        <h2>{texts.results}</h2>
        <p className="dim small">{texts.resultsHint}</p>
        {list("files", texts.noResults)}
      </section>
      {!problem && (
        <section>
          <h2>{texts.given}</h2>
          <p className="dim small">{texts.givenHint}</p>
          <EntryList
            entries={folders}
            label={texts.givenPlaceholder}
            removeLabel={texts.removeGiven}
            onChange={changeFolders}
          />
        </section>
      )}
      <section>
        <h2>{texts.memory}</h2>
        <p className="dim small">{texts.memoryHint}</p>
        {list("memory", texts.noMemory)}
      </section>
    </>
  );
}

/** Who wrote a file, and when */
function Origin({ file: { expert, updatedAt } }: { file: ProjectFile }) {
  const texts = useTexts().project;
  const people = usePeople();
  const time = formatMoment(updatedAt, useLanguage());
  return <small>{expert === undefined ? time : texts.writtenBy(people(expert).name, time)}</small>;
}

type ViewProps = {
  project: string;
  file: string;
  /** What the list says about it. Not set if the list has yet to load, or if the file is gone */
  known: ProjectFile | undefined;
  /** All conversations of the project */
  chats: ChatSummary[];
  onDelete: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** One file of a project, to read */
export function FileView({ project, file, known, chats, onDelete, onError }: ViewProps) {
  const { project: texts, chats: chatTexts } = useTexts();
  const [shown, setShown] = useState<ShownFile | null>(null);
  const [deleting, setDeleting] = useState(false);
  const source = chats.find(({ id }) => id === known?.chatId);

  // Reads it again when it has changed.
  useEffect(() => {
    let current = true;
    fetchProjectFile(project, file).then((shown) => current && setShown(shown), onError);
    return () => {
      current = false;
    };
  }, [project, file, known?.updatedAt]);

  async function remove() {
    try {
      await deleteProjectFile(project, file);
      await onDelete();
      location.hash = projectLink(project, "files");
    } catch (error) {
      onError(error);
    }
  }

  return (
    <>
      {known && <Origin file={known} />}
      <div className="choices">
        <a className="plain" href={projectCopyLink(project, file)} download={file.split("/").at(-1)}>
          {texts.save}
        </a>
        {source && (
          <a className="plain" href={chatLink(source.id)}>
            {texts.seeSource}
          </a>
        )}
        {deleting ? (
          <>
            <span className="small dim">{chatTexts.deleteWarning}</span>
            <button type="button" className="plain alert" onClick={() => void remove()}>
              {chatTexts.confirmDelete}
            </button>
            <button type="button" className="plain" onClick={() => setDeleting(false)}>
              {chatTexts.cancel}
            </button>
          </>
        ) : (
          <button type="button" className="plain" onClick={() => setDeleting(true)}>
            {texts.delete}
          </button>
        )}
      </div>
      {shown?.cut && <p className="notice">{texts.cut}</p>}
      {shown?.text === null && <p>{texts.notText}</p>}
      <div className="assistant">
        {shown?.text != null && <Content project={project} file={file} text={shown.text} cut={shown.cut} />}
      </div>
    </>
  );
}

type ContentProps = { project: string; file: string; text: string; cut: boolean };

function Content({ project, file, text, cut }: ContentProps) {
  if (/\.md$/i.test(file)) {
    return (
      <NoteText text={text} file={file} linkTo={(other) => projectLink(project, "files", other)} />
    );
  }
  if (/\.[ct]sv$/i.test(file)) {
    return (
      <Suspense>
        <CsvView text={text} cut={cut} />
      </Suspense>
    );
  }
  return <pre>{text}</pre>;
}
