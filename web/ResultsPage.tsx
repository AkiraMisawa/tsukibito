import { useCallback, useContext, useState, type MouseEvent } from "react";
import { localDay } from "../shared/days.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { nameOf, OUTSIDE, type Result } from "../shared/projects.ts";
import { normalize, wordsOf } from "../shared/words.ts";
import { fetchResults, toProblem } from "./api.ts";
import { GoContext, takePressed, useGo, type Frame } from "./beside.ts";
import { formatTime, nameDate } from "./dates.ts";
import { ProjectIcon } from "./Face.tsx";
import { FILE_KINDS, fileKindOf, type FileKind } from "./fileKinds.ts";
import { FilePicture } from "./FilePicture.tsx";
import { FileView } from "./FileView.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { PageMain } from "./PageMain.tsx";
import { Offer } from "./parts.ts";
import { usePeople } from "./people.ts";
import { projectLink, resultLink, resultsLink } from "./place.ts";
import { usePlaceNames } from "./placeNames.ts";
import { useFresh, useProjectFiles } from "./ProjectFiles.tsx";
import { ShownPane, type OpenPage } from "./ShownPane.tsx";
import type { Overview } from "./useOverview.ts";
import { useKeptState } from "./useWayBack.ts";

/** The projects can be many, with folders that somebody else fills. */
const REFRESH_INTERVAL_MS = 5000;

type View = { words: string; project: string; kind: FileKind | null };

type PageProps = {
  /** The one that belongs to no project and is open from the beginning */
  file?: string;
  overview: Overview;
};

/** What the conversations have made, in all projects and outside of them */
export function ResultsPage({ file, overview }: PageProps) {
  const texts = useTexts().results;
  const [results] = useFresh(fetchResults, REFRESH_INTERVAL_MS);
  const go = useGo();
  const isBeside = useContext(GoContext) !== null;
  const nameOfPlace = usePlaceNames(overview);
  const [view, setView] = useKeptState<View>("results", { words: "", project: "", kind: null });
  const [page, setPage] = useState<OpenPage | null>(file ? pageOf(resultLink(file)) : null);
  const [offer] = useState(() => new Offer());
  const language = useLanguage();
  const people = usePeople();
  const { projects, chats } = overview;

  function follow(event: MouseEvent) {
    // Beside a conversation, it opens where the list is.
    const link = isBeside ? null : takePressed(event, 'a[href^="#"]');
    if (link !== null) setPage(pageOf(link));
  }

  function close() {
    setPage(null);
    if (file) go(resultsLink);
  }

  const nameOfProject = (id: string) => (id === OUTSIDE ? texts.outside : (projects.find((each) => each.id === id)?.name ?? id));
  const words = wordsOf(view.words);
  const isFound = ({ title, file, project, expert, chatId }: Result) => {
    const topic = chats.find(({ id }) => id === chatId)?.title;
    const writer = expert !== undefined && people(expert).name;
    const text = normalize([title, nameOf(file), topic, writer, project !== OUTSIDE && nameOfProject(project)].filter(Boolean).join("\n"));
    return words.every((word) => text.includes(word));
  };
  const known = (results ?? []).filter((result) => (!view.project || result.project === view.project) && isFound(result));
  const countOf = (kind: FileKind | null) => (kind ? known.filter(({ file }) => fileKindOf(file) === kind) : known).length;
  const kinds = [null, ...FILE_KINDS.filter((kind) => kind === view.kind || countOf(kind) > 0)];
  const shown = view.kind ? known.filter(({ file }) => fileKindOf(file) === view.kind) : known;
  const days = Map.groupBy(shown, ({ updatedAt }) => localDay(new Date(updatedAt)));
  const inUse = projects.filter(({ id }) => id === view.project || results?.some(({ project }) => project === id));

  return (
    <div className="with-panel">
      <PageMain>
        <div className="column results">
          {results?.length === 0 ? (
            <p className="dim">{texts.none}</p>
          ) : (
            <div className="find">
              <input
                type="search"
                placeholder={texts.search}
                aria-label={texts.search}
                value={view.words}
                onChange={({ target }) => setView({ ...view, words: target.value })}
              />
              {inUse.length > 0 && (
                <select
                  aria-label={texts.place}
                  value={view.project}
                  onChange={({ target }) => setView({ ...view, project: target.value })}
                >
                  <option value="">{texts.everywhere}</option>
                  <option value={OUTSIDE}>{texts.outside}</option>
                  {inUse.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          {kinds.length > 2 && (
            <div className="tabs" role="group" aria-label={texts.kind}>
              {kinds.map((kind) => (
                <button key={kind} type="button" aria-pressed={view.kind === kind} onClick={() => setView({ ...view, kind })}>
                  {`${texts.kinds[kind ?? "all"]} ${countOf(kind)}`}
                </button>
              ))}
            </div>
          )}
          {results && results.length > 0 && shown.length === 0 && <p className="dim">{texts.notFound}</p>}
          <div onClickCapture={follow}>
            {[...days].map(([day, made]) => (
              <section key={day}>
                <h2>{nameDate(made[0]!.updatedAt, language)}</h2>
                <ul>
                  {made.map((result) => (
                    <ResultRow
                      key={`${result.project} ${result.file}`}
                      result={result}
                      place={nameOfProject(result.project)}
                      openLink={page?.link}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </PageMain>
      {page && (
        <ShownPane
          page={page}
          nameOf={nameOfPlace}
          offer={offer}
          // After deleting it, a file leads to the list, which is here already.
          onChange={(page) => (page.link === resultsLink ? close() : setPage(page))}
          onClose={close}
        />
      )}
    </div>
  );
}

const pageOf = (link: string): OpenPage => ({ link, found: [], before: [] });

type RowProps = { result: Result; place: string; openLink: string | undefined };

function ResultRow({ result, place, openLink }: RowProps) {
  const { project, file, title, expert, updatedAt } = result;
  const people = usePeople();
  const language = useLanguage();
  const link = projectLink(project, "files", file);
  const name = nameOf(file);
  return (
    <li>
      <a href={link} aria-current={link === openLink || undefined}>
        <FilePicture name={name} />
        <span>
          <b>{title}</b>
          {name !== title && <small>{name}</small>}
        </span>
        <small className="where">
          {project !== OUTSIDE && <ProjectIcon />}
          <span>{place}</span>
        </small>
        <small>{expert !== undefined && people(expert).name}</small>
        <time dateTime={updatedAt}>{formatTime(updatedAt, language)}</time>
      </a>
    </li>
  );
}

type BesideProps = { file: string; overview: Overview; frame: Frame };

/** A result that belongs to no project, beside a conversation or the list */
export function ResultBeside({ file, overview, frame }: BesideProps) {
  const texts = useTexts();
  const [files, reload] = useProjectFiles(OUTSIDE);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [offer] = useState(() => new Offer());
  const known = files?.find((each) => each.file === file);
  const report = useCallback((error: unknown) => setProblem(toProblem(error)), []);
  return frame(
    known?.title,
    <div className="scroll">
      {problem && (
        <p className="notice error" role="alert">
          {explain(texts, problem)}
        </p>
      )}
      <FileView
        key={file}
        project={OUTSIDE}
        file={file}
        known={known}
        files={files}
        chats={overview.chats}
        offer={offer}
        added={[]}
        onPoint={() => {}}
        onTakeOut={() => {}}
        onChange={reload}
        onError={report}
      />
    </div>,
  );
}
