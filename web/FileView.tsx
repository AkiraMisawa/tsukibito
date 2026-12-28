import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import type { FileVersion, ProjectFile, ShownFile } from "../shared/projects.ts";
import {
  deleteProjectFile,
  fetchFileVersions,
  fetchProjectFile,
  projectCopyLink,
  restoreProjectFile,
} from "./api.ts";
import { CopyButton } from "./CopyButton.tsx";
import { copy, copyShown } from "./copying.ts";
import { useOrigin } from "./fileTexts.ts";
import { useTexts } from "./language.ts";
import { NoteText } from "./NoteText.tsx";
import { Origins } from "./Origins.tsx";
import { chatLink, projectLink } from "./place.ts";

const CsvView = lazy(() => import("./CsvView.tsx"));
const FileDifference = lazy(() => import("./FileDifference.tsx"));
const SheetView = lazy(() => import("./SheetView.tsx"));
const SheetDifference = lazy(() => import("./SheetDifference.tsx"));

const MAX_PLACES = 10;

type Props = {
  project: string;
  file: string;
  /** What the list says about it. Not set if the list has yet to load, or if the file is gone */
  known: ProjectFile | undefined;
  /** All conversations of the project */
  chats: ChatSummary[];
  /** Loads the list again. */
  onChange: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** What was loaded together, so that a text never stands below the number of another version */
type Loaded = {
  versions: FileVersion[];
  /** The number of the version */
  version: number;
  shown: ShownFile;
  /** The version before, if they are compared */
  before: ShownFile | null;
};

/** One file of a project, to read */
export function FileView({ project, file, known, chats, onChange, onError }: Props) {
  const { project: texts, chats: chatTexts } = useTexts();
  const origin = useOrigin();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  /** The number of an earlier version. null for the newest one, also when there is a newer one later */
  const [chosen, setChosen] = useState<number | null>(null);
  const [comparing, setComparing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /** When the user has saved something here, for spreadsheets */
  const [own] = useState(() => new Set<string>());
  const view = useRef<HTMLDivElement>(null);

  // Reads it again when it has changed.
  useEffect(() => {
    let current = true;
    async function load(): Promise<Loaded> {
      const versions = await fetchFileVersions(project, file);
      const version = chosen ?? versions[0]!.version;
      const [shown, before] = await Promise.all([
        fetchProjectFile(project, file, version),
        comparing && version > 1 ? fetchProjectFile(project, file, version - 1) : null,
      ]);
      return { versions, version, shown, before };
    }
    load().then(
      (loaded) => current && setLoaded(loaded),
      (error) => current && onError(error),
    );
    return () => {
      current = false;
    };
  }, [project, file, known?.updatedAt, chosen, comparing]);

  async function remove() {
    try {
      await deleteProjectFile(project, file);
      await onChange();
      // The user may have opened something else meanwhile.
      if (location.hash === projectLink(project, "files", file)) location.hash = projectLink(project, "files");
    } catch (error) {
      onError(error);
    }
  }

  async function restore(version: number) {
    try {
      await restoreProjectFile(project, file, version);
      await onChange();
      setChosen(null);
      setComparing(false);
    } catch (error) {
      onError(error);
    }
  }

  function list(places: string[]): string {
    const named = places.slice(0, MAX_PLACES).join(", ");
    const more = places.length - MAX_PLACES;
    return more > 0 ? texts.origin.andMore(named, more) : named;
  }

  if (!loaded) return null;
  const { versions, version, shown, before } = loaded;
  const newest = versions[0]!;
  const about = versions.find((each) => each.version === version)!;
  const source = chats.find(({ id }) => id === about.chatId);
  const linkTo = (other: string) => projectLink(project, "files", other);
  const isSheet = /\.xlsx$/i.test(file);
  const isShown = isSheet || shown.text !== null;
  const content = <Content file={file} text={shown.text ?? ""} cut={shown.cut} linkTo={linkTo} />;

  return (
    <>
      <div className="file-bar">
        <div className="choices">
          {newest.version > 1 ? (
            <select
              aria-label={texts.versions}
              value={version}
              onChange={({ target }) => {
                const number = Number(target.value);
                setChosen(number === newest.version ? null : number);
              }}
            >
              {versions.map((each) => (
                <option key={each.version} value={each.version}>
                  {`${texts.version(each.version)} · ${origin(each)}`}
                </option>
              ))}
            </select>
          ) : (
            <small>{origin(about)}</small>
          )}
          {version > 1 && isShown && (
            <button
              type="button"
              className="plain"
              aria-pressed={comparing}
              onClick={() => setComparing(!comparing)}
            >
              {texts.compare}
            </button>
          )}
        </div>
        <div className="choices">
          {source && (
            <a className="plain" href={chatLink(source.id)}>
              {texts.seeSource}
            </a>
          )}
          <a
            className="plain"
            href={projectCopyLink(project, file, version)}
            download={file.split("/").at(-1)}
          >
            {texts.save}
          </a>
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
        {isShown && (
          <CopyButton
            label={texts.copyShown}
            copy={() => copy(copyShown(view.current!, (!before && shown.text) || view.current!.innerText))}
            onError={onError}
          />
        )}
        {version < newest.version && (
          <p className="choices">
            {texts.earlier(version, newest.version)}
            <button type="button" className="plain" onClick={() => void restore(version)}>
              {texts.bringBack}
            </button>
          </p>
        )}
      </div>
      {!isSheet && version === newest.version && newest.origins && (
        <Origins project={project} file={file} onRead={onChange} />
      )}
      {about.mayMiss && <p className="notice">{texts.origin.mayMiss(list(about.mayMiss))}</p>}
      {(shown.cut || before?.cut) && <p className="notice">{texts.cut}</p>}
      {!isShown && <p>{texts.notText}</p>}
      <div className={isSheet && !before ? "sheet-view" : "assistant"} ref={view}>
        {isSheet ? (
          <Suspense>
            {before ? (
              <SheetDifference project={project} file={file} version={version} updatedAt={about.updatedAt} />
            ) : (
              <SheetView
                key={version === newest.version ? "newest" : version}
                project={project}
                file={file}
                earlier={version === newest.version ? null : version}
                updatedAt={about.updatedAt}
                hasOrigins={Boolean(newest.origins)}
                own={own}
                onChange={onChange}
                onError={onError}
              />
            )}
          </Suspense>
        ) : (
          shown.text !== null &&
          (before === null ? (
            content
          ) : before.text === null ? (
            <p>{texts.notComparable}</p>
          ) : (
            <Suspense fallback={content}>
              <FileDifference file={file} before={before.text} after={shown.text} linkTo={linkTo} />
            </Suspense>
          ))
        )}
      </div>
    </>
  );
}

type ContentProps = { file: string; text: string; cut: boolean; linkTo: (file: string) => string };

function Content({ file, text, cut, linkTo }: ContentProps) {
  if (/\.md$/i.test(file)) return <NoteText text={text} file={file} linkTo={linkTo} />;
  if (/\.[ct]sv$/i.test(file)) {
    return (
      <Suspense>
        <CsvView text={text} cut={cut} />
      </Suspense>
    );
  }
  return <pre>{text}</pre>;
}
