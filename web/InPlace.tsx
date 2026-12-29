import { useCallback, useEffect, useState } from "react";
import { explain, type Problem } from "../shared/problems.ts";
import type { GivenView } from "../shared/projects.ts";
import { copyToProject, fetchGiven, toProblem } from "./api.ts";
import { formatMoment } from "./dates.ts";
import { FilePicture } from "./FilePicture.tsx";
import { Content } from "./FileView.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { givenLink, projectLink } from "./place.ts";

/** The last part of a path, which can be one of Windows */
export const lastOf = (path: string): string => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

type Props = {
  project: string;
  /** As the project names it, or a complete path below it */
  place: string;
  /** Loads the files of the project again. */
  onFiles: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** A folder or a file that a project uses where the user has it, to look at */
export function InPlace({ project, place, onFiles, onError }: Props) {
  const allTexts = useTexts();
  const { adding: texts, ...projectTexts } = allTexts.project;
  const language = useLanguage();
  const [view, setView] = useState<GivenView | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  const look = useCallback(async () => {
    try {
      setView(await fetchGiven(project, place));
      setProblem(null);
    } catch (error) {
      setProblem(toProblem(error));
    }
  }, [project, place]);

  // Whoever has changed something in another program comes back to this window.
  useEffect(() => {
    const lookNow = () => void look();
    lookNow();
    addEventListener("focus", lookNow);
    return () => removeEventListener("focus", lookNow);
  }, [look]);

  async function copy(path: string) {
    try {
      const { file } = await copyToProject(project, path);
      await onFiles();
      location.hash = projectLink(project, "files", file);
    } catch (error) {
      onError(error);
    }
  }

  const facts = ({ size, modifiedAt }: { size: number; modifiedAt: string }) =>
    `${formatMoment(modifiedAt, language)} · ${formatSize(size, language)}`;

  if (problem) return <p className="notice">{explain(allTexts, problem)}</p>;
  if (!view) return null;
  return (
    <>
      <div className="file-bar">
        <small>{texts.inPlace(view.path)}</small>
        <div className="choices">
          {view.kind === "file" && <small>{facts(view)}</small>}
          {view.parent !== null && (
            <a className="plain" href={givenLink(project, view.parent)}>
              {texts.parent}
            </a>
          )}
          {view.kind === "file" && (
            <button type="button" className="plain" onClick={() => void copy(view.path)}>
              {texts.copy}
            </button>
          )}
        </div>
      </div>
      {view.kind === "folder" ? (
        <>
          {view.entries.length === 0 && <p className="small">{texts.emptyFolder}</p>}
          <ul>
            {view.entries.map((entry) => (
              <li key={entry.name} className="stored">
                <a href={givenLink(project, entry.path)}>
                  <FilePicture name={entry.name} isFolder={entry.isFolder} />
                  <span>
                    <b>{entry.name}</b>
                    <small>{entry.isFolder ? formatMoment(entry.modifiedAt, language) : facts(entry)}</small>
                  </span>
                </a>
              </li>
            ))}
          </ul>
          {view.more > 0 && <p className="small dim">{texts.more(view.more)}</p>}
        </>
      ) : (
        <>
          {view.cut && <p className="notice">{projectTexts.cut}</p>}
          {view.text === null ? (
            <p>{texts.notShown}</p>
          ) : (
            <div className="assistant">
              <Content
                file={view.path}
                text={view.text}
                cut={view.cut}
                // A text can lead to files beside it, which the app doesn't look for.
                linkTo={() => location.hash}
                rewritable={false}
                onSelect={() => {}}
              />
            </div>
          )}
        </>
      )}
    </>
  );
}

function formatSize(bytes: number, language: string): string {
  const [value, unit] = bytes >= 1e6 ? [bytes / 1e6, "megabyte"] : [Math.ceil(bytes / 1e3), "kilobyte"];
  return new Intl.NumberFormat(language, { style: "unit", unit, maximumFractionDigits: 1 }).format(value);
}
