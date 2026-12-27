import { useCallback, useEffect, useRef, useState, type SubmitEvent } from "react";
import type { Project, ProjectFile } from "../shared/projects.ts";
import { changeProject, fetchProjectFiles } from "./api.ts";
import { FileCard } from "./FileCard.tsx";
import { useOrigin } from "./fileTexts.ts";
import { useTexts } from "./language.ts";
import { projectLink } from "./place.ts";

const REFRESH_INTERVAL_MS = 2000;

/** What a project keeps, and a way to look again at once. undefined while it loads. */
export function useProjectFiles(project: string) {
  const [files, setFiles] = useState<ProjectFile[]>();

  const asked = useRef(0);
  const answered = useRef(0);

  const reload = useCallback(async () => {
    const number = ++asked.current;
    const found = await fetchProjectFiles(project);
    // An older answer can come later.
    if (number < answered.current) return;
    answered.current = number;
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
  const origin = useOrigin();
  const { folders, problem } = project;
  const results = files?.filter(({ kind }) => kind === "files");
  const memory = files?.filter(({ kind }) => kind === "memory");

  const changeFolders = (folders: string[]) =>
    changeProject(project.id, { folders }).then(onChange, onError);

  return (
    <>
      <section>
        <h2>{texts.results}</h2>
        <p className="dim small">{texts.resultsHint}</p>
        {results?.length === 0 && <p className="small">{texts.noResults}</p>}
        <ul className="file-cards">
          {results?.map((file) => (
            <li key={file.file}>
              <FileCard project={project.id} file={file} />
            </li>
          ))}
        </ul>
      </section>
      {!problem && (
        <section>
          <h2>{texts.given}</h2>
          <p className="dim small">{texts.givenHint}</p>
          <ul>
            {folders.map((path) => (
              <li key={path} className="given">
                <span className="path">{path}</span>
                <button
                  type="button"
                  className="round"
                  aria-label={texts.removeGiven(path)}
                  title={texts.removeGiven(path)}
                  onClick={() => void changeFolders(folders.filter((each) => each !== path))}
                >
                  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                    <path d="M3 3l10 10M13 3L3 13" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
          <AddFolder onAdd={(path) => changeFolders([...new Set([...folders, path])])} />
        </section>
      )}
      <section>
        <h2>{texts.memory}</h2>
        <p className="dim small">{texts.memoryHint}</p>
        {memory?.length === 0 && <p className="small">{texts.noMemory}</p>}
        <ul>
          {memory?.map((file) => (
            <li key={file.file}>
              <a className="item" href={projectLink(project.id, "files", file.file)}>
                <b>{file.title}</b>
                <small>{origin(file)}</small>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function AddFolder({ onAdd }: { onAdd: (path: string) => Promise<void> }) {
  const texts = useTexts().project;
  const [path, setPath] = useState("");

  function add(event: SubmitEvent) {
    event.preventDefault();
    if (path.trim()) void onAdd(path.trim()).then(() => setPath(""));
  }

  return (
    <form className="add-given" onSubmit={add}>
      <input
        value={path}
        placeholder={texts.givenPlaceholder}
        aria-label={texts.givenPlaceholder}
        onChange={(event) => setPath(event.target.value)}
      />
      <button type="submit">{texts.addGiven}</button>
    </form>
  );
}
